package box

import (
	"context"
	"errors"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"strings"
	"syscall"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/companyhost"
	"github.com/yeomyeonggeori/internkim/internal/durablefile"
	"github.com/yeomyeonggeori/internkim/internal/workqueue"
)

const (
	announceInterval      = 30 * time.Second
	SessionRenewalMargin  = 10 * time.Minute
	shortestSessionWait   = time.Minute
	companyCheckInterval  = time.Minute
	companyMarkerFileName = "company"
)

var (
	ErrNothingToTakeOver = errors.New("the company keeps no backup this box can open")
	ErrTakeOverUnderway  = errors.New("this box is restoring the company's newest backup")
)

type ClaimedPart string

const (
	ServesTheCompany   ClaimedPart = "serves"
	FollowsTheHolder   ClaimedPart = "follows"
	RestoresTheCompany ClaimedPart = "restores"
)

type Places struct {
	StateDirectoryPath        string
	PairingPageListenAddress  string
	ConnectionFilePath        string
	CredentialPaths           []string
	StagedCredentialPaths     []string
	WorkQueuePath             string
	ModelKeyPath              string
	ResetRequestPath          string
	CompanyStateDirectoryPath func(companyID string) string
}

type Daemon struct {
	Client                 Client
	Places                 Places
	Install                func(companyhost.Request) error
	CompaniesHeld          func() (companyhost.CompaniesHeld, error)
	ForgetCompanyDirectory func(companyID string) error
	ForgetEveryCompany     func() error
	TakeOverIsUnderway     func() bool
	TakeOver               func(ctx context.Context, session Session, keyring Keyring) error
	StandDown              func() error
	StopServices           func() error
	StandUp                func() error
	RestartServices        func() error
	FollowTheHolder        func(ctx context.Context, following Following)
	StopFollowingTheHolder func()
	ForgetWhatItFollowed   func() error
	LetGoOfWhatItFollowed  func() error

	DatabaseIsOlderThanTheLog func(ctx context.Context) (bool, error)

	FollowRelease     func(targetVersion string) error
	StartWorking      func(ctx context.Context, session Session)
	PackageVersion    string
	NameHost          func(ctx context.Context, companySlug string) error
	GetOnline         func(ctx context.Context, boxPublicKey string, hasCompany bool) error
	IsOnANetwork      func(ctx context.Context) bool
	ChangeWifi        func(ctx context.Context, ssid, password string) error
	ScanWifi          func(ctx context.Context) ([]NearbyNetwork, error)
	SetAdminPassword  func(ctx context.Context, password string) error
	LockAdminPassword func(ctx context.Context) error
	WatcherSleep      func(ctx context.Context, wait time.Duration) error
	Sleep             func(context.Context, time.Duration) error
	Now               func() time.Time
	Heartbeat         *Heartbeat
	MachineIsStopping func() bool
	KeepABaseBackup   func(ctx context.Context) error
	HolderWatch       *HolderWatch
	Woken             chan struct{}
}

func (daemon Daemon) Run(ctx context.Context) error {
	identity, errorValue := LoadOrCreateIdentity(identityPathIn(daemon.Places.StateDirectoryPath))
	if errorValue != nil {
		return errorValue
	}
	log.Printf("this box is %s", identity.PublicKey())
	if errorValue := daemon.resetIfAsked(ctx, identity); errorValue != nil {
		return errorValue
	}
	daemon.getOnlineWhenOffline(ctx, identity)
	if daemon.ChangeWifi != nil {
		watcherContext, stopWatcher := context.WithCancel(ctx)
		watcherDone := make(chan struct{})
		go func() {
			defer close(watcherDone)
			daemon.watchForWifiChanges(watcherContext, identity)
		}()
		defer func() { <-watcherDone }()
		defer stopWatcher()
	}
	if daemon.SetAdminPassword != nil {
		watcherContext, stopWatcher := context.WithCancel(ctx)
		watcherDone := make(chan struct{})
		go func() {
			defer close(watcherDone)
			daemon.watchForAdminPassword(watcherContext, identity)
		}()
		defer func() { <-watcherDone }()
		defer stopWatcher()
	}
	var page *pairingPage
	if daemon.installedCompany() == "" {
		page = daemon.openPairingPage(identity)
	}
	defer func() { page.close() }()
	for {
		wait, isClaimed, errorValue := daemon.step(ctx, identity, page)
		if errorValue == nil || isClaimed {
			page = daemon.pairingPageFor(isClaimed, page, identity)
		}
		if errorValue != nil {
			wait = announceInterval
			log.Printf("%v; trying again in %s", errorValue, wait)
			daemon.getOnlineWhenOffline(ctx, identity)
		}
		if errorValue := daemon.sleep(ctx, wait); errorValue != nil {
			daemon.releaseTheCompanyIfTheMachineStops(identity)
			return nil
		}
	}
}

func (daemon Daemon) pairingPageFor(isClaimed bool, page *pairingPage, identity Identity) *pairingPage {
	if isClaimed {
		page.close()
		return nil
	}
	if page == nil {
		return daemon.openPairingPage(identity)
	}
	return page
}

func (daemon Daemon) step(ctx context.Context, identity Identity, page *pairingPage) (time.Duration, bool, error) {
	session, isClaimed, errorValue := daemon.Client.Session(ctx, identity, daemon.PackageVersion, daemon.leaseAcknowledgment())
	if errorValue != nil {
		return 0, false, errorValue
	}
	if !isClaimed {
		daemon.nameHost(ctx, "")
		daemon.endTheHolderWatch()
		if errorValue := daemon.stopServing("no company holds this box any longer"); errorValue != nil {
			return 0, false, errorValue
		}
		if errorValue := daemon.letGoOfWhatItFollowed(); errorValue != nil {
			return 0, false, errorValue
		}
		return announceInterval, false, daemon.announceOverEachFamily(ctx, identity, page.localPage())
	}
	daemon.nameHost(ctx, session.Configuration.Company.Slug)
	if errorValue := forgetPairingCode(daemon.Places.StateDirectoryPath); errorValue != nil {
		return 0, true, errorValue
	}
	if errorValue := rememberAppURL(daemon.Places.StateDirectoryPath, session.Configuration.AppURL); errorValue != nil {
		return 0, true, errorValue
	}
	wait, errorValue := daemon.serveClaimed(ctx, session, identity)
	return wait, true, errorValue
}

func (daemon Daemon) serveClaimed(ctx context.Context, session Session, identity Identity) (time.Duration, error) {
	if errorValue := daemon.forgetAnEarlierCompany(ctx, session.Configuration.Company.ID, session.Configuration.Company.Name); errorValue != nil {
		return 0, errorValue
	}
	keyring, errorValue := daemon.keyringFor(identity, session)
	if errorValue != nil {
		return 0, errorValue
	}
	daemon.handOnCompanyKey(ctx, keyring, session)
	if !keyring.HoldsCompanyKey(session.SealingKey) {
		daemon.sayWhoHandsTheCompanyKey(session)
		return announceInterval, nil
	}
	if !session.HoldsTheCompany {
		if errorValue := daemon.stopServing(fmt.Sprintf("another box serves %s now", session.Configuration.Company.Name)); errorValue != nil {
			return 0, errorValue
		}
		daemon.watchTheHolder(ctx, identity)
		daemon.standBy(ctx, session)
		daemon.followTheHolder(ctx, session, keyring, identity)
		return daemon.untilNextCheck(session), nil
	}
	daemon.endTheHolderWatch()
	daemon.stopFollowingTheHolder()
	if errorValue := daemon.stopServingDataThatFellBehind(ctx, session); errorValue != nil {
		return 0, errorValue
	}
	daemon.holdTheLease(ctx, session)
	daemon.keepTheQueueAddress(session)
	if daemon.installedCompany() == session.Configuration.Company.ID {
		return daemon.untilNextCheck(session), errors.Join(daemon.forgetWhatItFollowed(), daemon.renew(session, keyring))
	}
	if daemon.holdsTheNewestData(session) {
		log.Printf("no other box has served %s since this one did, so this box goes on with the data it holds", session.Configuration.Company.Name)
	} else if isTakingOver, errorValue := daemon.takeOver(ctx, session, keyring); errorValue != nil || isTakingOver {
		return min(announceInterval, daemon.untilNextCheck(session)), errorValue
	}
	modelKey, errorValue := companyModelKey(session, keyring)
	if errorValue != nil {
		return 0, errorValue
	}
	hasInstalled, errorValue := daemon.installUnlessInstalled(session, modelKey)
	if errorValue != nil {
		return 0, errorValue
	}
	if hasInstalled && modelKey != "" {
		if errorValue := daemon.noteModelKeyFromCompany(); errorValue != nil {
			return 0, errorValue
		}
	}
	return daemon.untilNextCheck(session), nil
}

func (daemon Daemon) takeOver(ctx context.Context, session Session, keyring Keyring) (bool, error) {
	if daemon.TakeOver == nil {
		return false, nil
	}
	errorValue := daemon.TakeOver(ctx, session, keyring)
	switch {
	case errors.Is(errorValue, ErrNothingToTakeOver) && session.KeepsBackups:
		return true, fmt.Errorf("%s keeps backups, and the hosted store holds no base backup or snapshot sealed to the company's current key, so this box does not start the company fresh", session.Configuration.Company.Name)
	case errors.Is(errorValue, ErrNothingToTakeOver):
		log.Printf("%s keeps no backup yet, so this box starts the company fresh", session.Configuration.Company.Name)
		return false, nil
	case errors.Is(errorValue, ErrTakeOverUnderway):
		log.Printf("this box is taking %s over from its newest backup", session.Configuration.Company.Name)
		return true, nil
	case errorValue != nil:
		return true, fmt.Errorf("taking %s over: %w", session.Configuration.Company.Name, errorValue)
	}
	return false, nil
}

func (daemon Daemon) keyringFor(identity Identity, session Session) (Keyring, error) {
	return KeyringFor(identity, daemon.Places.StateDirectoryPath, session.Configuration.Company.ID, session.SealingKey, session.SealedCompanyKey)
}

func (daemon Daemon) handOnCompanyKey(ctx context.Context, keyring Keyring, session Session) {
	if len(session.AwaitingCompanyKey) == 0 || !keyring.HoldsCompanyKey(session.SealingKey) {
		return
	}
	sealed, errorValue := keyring.SealCompanyKeyFor(session.Configuration.Company.ID, session.AwaitingCompanyKey)
	if errorValue == nil {
		errorValue = daemon.Client.HandOnCompanyKey(ctx, keyring.Identity, sealed)
	}
	if errorValue != nil {
		log.Printf("handing the company key to %d waiting keys: %v; trying again at the next check", len(session.AwaitingCompanyKey), errorValue)
		return
	}
	log.Printf("handed the company key to %d of %s's boxes and administrators' passkeys", len(sealed), session.Configuration.Company.Name)
}

func (daemon Daemon) sayWhoHandsTheCompanyKey(session Session) {
	name := session.Configuration.Company.Name
	if session.AwaitsAnAdministrator {
		log.Printf("%s connected this box, and none of its boxes holds the company key; waiting for an admin to unseal it with their passkey at %s/settings/setup", name, strings.TrimRight(session.Configuration.AppURL, "/"))
		return
	}
	log.Printf("%s connected this box; it waits for another of the company's boxes to hand it the company key", name)
}

func (daemon Daemon) standBy(ctx context.Context, session Session) {
	daemon.followTheRelease(session)
	if daemon.StartWorking != nil {
		daemon.StartWorking(ctx, session)
	}
}

func (daemon Daemon) stopServing(reason string) error {
	daemon.releaseTheLease()
	if daemon.installedCompany() == "" && !daemon.takeOverIsUnderway() && !daemon.hasTheCompanysConnection() {
		return nil
	}
	log.Printf("%s, so this box stops the company's services", reason)
	daemon.forgetTheQueueAddress()
	if daemon.StandDown != nil {
		if errorValue := daemon.StandDown(); errorValue != nil {
			return fmt.Errorf("stopping the company's services: %w", errorValue)
		}
	}
	return ForgetInstalledCompany(daemon.Places.StateDirectoryPath)
}

func (daemon Daemon) keepTheQueueAddress(session Session) {
	if daemon.Places.WorkQueuePath == "" {
		return
	}
	address := workqueue.Address{GatewayURL: session.Configuration.GatewayURL, CompanyID: session.Configuration.Company.ID}
	if errorValue := workqueue.Write(daemon.Places.WorkQueuePath, address); errorValue != nil {
		log.Printf("writing the company's work queue address: %v; this box runs all its work itself until the next check", errorValue)
	}
}

func (daemon Daemon) forgetTheQueueAddress() {
	if daemon.Places.WorkQueuePath == "" {
		return
	}
	if errorValue := workqueue.Forget(daemon.Places.WorkQueuePath); errorValue != nil {
		log.Printf("forgetting the company's work queue address: %v", errorValue)
	}
}

func (daemon Daemon) followTheRelease(session Session) {
	if daemon.FollowRelease == nil || session.TargetVersion == "" || session.TargetVersion == daemon.PackageVersion {
		return
	}
	log.Printf("the box that holds %s is updating to %s, so this box takes it first", session.Configuration.Company.Name, session.TargetVersion)
	if errorValue := daemon.FollowRelease(session.TargetVersion); errorValue != nil {
		log.Printf("taking %s: %v; the box that holds the company waits, and this box tries again at the next check", session.TargetVersion, errorValue)
	}
}

func (daemon Daemon) announce(ctx context.Context, identity Identity, page LocalPage) error {
	_, hasLiveCode, errorValue := ShownPairingCode(daemon.Places.StateDirectoryPath, daemon.now())
	if errorValue != nil {
		return errorValue
	}
	announcement, errorValue := daemon.Client.Announce(ctx, identity, AnnouncementRequest{
		WantsPairingCode: !hasLiveCode,
		LocalPage:        page,
	})
	if errorValue != nil {
		return errorValue
	}
	if announcement.IsClaimed {
		log.Printf("a company claimed this box; asking for its session")
		return forgetPairingCode(daemon.Places.StateDirectoryPath)
	}
	if announcement.PairingCode == nil {
		return nil
	}
	log.Printf("connect this box at %s/settings/setup with the code %s before %s",
		strings.TrimRight(daemon.Client.AppURL, "/"), announcement.PairingCode.Code,
		announcement.PairingCode.ExpiresAt.Local().Format("15:04"))
	return showPairingCode(daemon.Places.StateDirectoryPath, *announcement.PairingCode)
}

func (daemon Daemon) renew(session Session, keyring Keyring) error {
	if errorValue := KeepTheSession(daemon.Places, session.Session.AccessToken); errorValue != nil {
		return errorValue
	}
	if session.SealedModelKey == nil {
		return daemon.giveBackModelKey(session.Configuration.Company.Name)
	}
	modelKey, errorValue := keyring.OpenModelKey(*session.SealedModelKey, session.Configuration.Company.ID)
	if errorValue != nil {
		return errorValue
	}
	return daemon.keepModelKey(session.Configuration.Company.Name, modelKey)
}

func companyModelKey(session Session, keyring Keyring) (string, error) {
	if session.SealedModelKey == nil {
		return "", nil
	}
	return keyring.OpenModelKey(*session.SealedModelKey, session.Configuration.Company.ID)
}

func (daemon Daemon) InstallWithConnectionFile(ctx context.Context, connectionKey string, modelKey string, promptForModelKey func() (string, error)) (ClaimedPart, error) {
	identity, errorValue := LoadOrCreateIdentity(identityPathIn(daemon.Places.StateDirectoryPath))
	if errorValue != nil {
		return "", errorValue
	}
	if errorValue := daemon.Client.Claim(ctx, identity, connectionKey); errorValue != nil {
		return "", errorValue
	}
	session, isClaimed, errorValue := daemon.Client.Session(ctx, identity, daemon.PackageVersion, nil)
	if errorValue != nil {
		return "", errorValue
	}
	if !isClaimed {
		return "", fmt.Errorf("the central plane accepted the connection file and then gave this computer no company")
	}
	if errorValue := daemon.forgetAnEarlierCompany(ctx, session.Configuration.Company.ID, session.Configuration.Company.Name); errorValue != nil {
		return "", errorValue
	}
	if errorValue := rememberAppURL(daemon.Places.StateDirectoryPath, session.Configuration.AppURL); errorValue != nil {
		return "", errorValue
	}
	part, errorValue := daemon.partGivenBy(ctx, session)
	if errorValue != nil || part != ServesTheCompany {
		return part, errorValue
	}
	return part, daemon.installFor(session, modelKey, promptForModelKey)
}

func (daemon Daemon) partGivenBy(ctx context.Context, session Session) (ClaimedPart, error) {
	if !session.HoldsTheCompany {
		return FollowsTheHolder, nil
	}
	if !session.KeepsBackups || daemon.holdsTheNewestData(session) {
		return ServesTheCompany, nil
	}
	if daemon.installedCompany() != session.Configuration.Company.ID {
		return RestoresTheCompany, nil
	}
	fellBehind, errorValue := daemon.dataFellBehind(ctx, session)
	if errorValue != nil {
		return "", fmt.Errorf("asking whether another box has served %s since this computer did, before installing over what it holds: %w", session.Configuration.Company.Name, errorValue)
	}
	if fellBehind {
		return RestoresTheCompany, nil
	}
	return ServesTheCompany, nil
}

func askNobodyForAModelKey() (string, error) {
	return "", nil
}

func (daemon Daemon) installFor(session Session, modelKey string, promptForModelKey func() (string, error)) error {
	return holdingTheInstallLock(daemon.Places.StateDirectoryPath, func() error {
		return daemon.installTheServer(session, modelKey, promptForModelKey)
	})
}

func (daemon Daemon) installUnlessInstalled(session Session, modelKey string) (bool, error) {
	hasInstalled := false
	errorValue := holdingTheInstallLock(daemon.Places.StateDirectoryPath, func() error {
		if daemon.installedCompany() == session.Configuration.Company.ID {
			return nil
		}
		hasInstalled = true
		return daemon.installTheServer(session, modelKey, askNobodyForAModelKey)
	})
	return hasInstalled, errorValue
}

func (daemon Daemon) installTheServer(session Session, modelKey string, promptForModelKey func() (string, error)) error {
	connection := connectionOf(session)
	log.Printf("installing the server for %s", connection.Company.Name)
	if errorValue := daemon.Install(companyhost.Request{
		Connection:         connection,
		StateDirectoryPath: daemon.Places.CompanyStateDirectoryPath(connection.Company.ID),
		ModelKey:           modelKey,
		PromptForModelKey:  promptForModelKey,
	}); errorValue != nil {
		return fmt.Errorf("installing the server for %s: %w", connection.Company.Name, errorValue)
	}
	return MarkInstalled(daemon.Places.StateDirectoryPath, HeldUnder(session, daemon.PackageVersion))
}

func MarkInstalledCompany(stateDirectoryPath, companyID string) error {
	return durablefile.Write(filepath.Join(stateDirectoryPath, companyMarkerFileName), []byte(companyID+"\n"), 0o600)
}

func ForgetInstalledCompany(stateDirectoryPath string) error {
	errorValue := os.Remove(filepath.Join(stateDirectoryPath, companyMarkerFileName))
	if errors.Is(errorValue, os.ErrNotExist) {
		return nil
	}
	return errorValue
}

func connectionOf(session Session) companyhost.Connection {
	return companyhost.Connection{
		SchemaVersion: session.Configuration.SchemaVersion,
		AppURL:        session.Configuration.AppURL,
		Company:       session.Configuration.Company,
		CentralPlane:  session.Configuration.CentralPlane,
		GatewayURL:    session.Configuration.GatewayURL,
		AgentKey:      session.Session.AccessToken,
	}
}

func (daemon Daemon) untilNextCheck(session Session) time.Duration {
	untilRenewal := time.Unix(session.Session.ExpiresAt, 0).Sub(daemon.now()) - SessionRenewalMargin
	untilTheCheck := companyCheckInterval
	if daemon.Heartbeat != nil {
		untilTheCheck = daemon.Heartbeat.CheckWithin(untilTheCheck)
	}
	return min(max(untilRenewal, shortestSessionWait), untilTheCheck)
}

func (daemon Daemon) nameHost(ctx context.Context, companySlug string) {
	if daemon.NameHost == nil {
		return
	}
	if errorValue := daemon.NameHost(ctx, companySlug); errorValue != nil {
		log.Printf("naming this box for its company: %v; it keeps its current host name", errorValue)
	}
}

func (daemon Daemon) getOnlineWhenOffline(ctx context.Context, identity Identity) {
	if daemon.GetOnline == nil {
		return
	}
	if daemon.installedCompany() != "" && !daemon.isOffEveryNetwork(ctx) {
		return
	}
	if errorValue := daemon.GetOnline(ctx, identity.PublicKey(), daemon.installedCompany() != ""); errorValue != nil {
		log.Printf("getting this box online: %v; it announces itself once a network is there", errorValue)
	}
}

func (daemon Daemon) isOffEveryNetwork(ctx context.Context) bool {
	return daemon.IsOnANetwork != nil && !daemon.IsOnANetwork(ctx)
}

func (daemon Daemon) installedCompany() string {
	return installedCompanyIn(daemon.Places.StateDirectoryPath)
}

func (daemon Daemon) now() time.Time {
	if daemon.Now == nil {
		return time.Now()
	}
	return daemon.Now()
}

func (daemon Daemon) sleep(ctx context.Context, wait time.Duration) error {
	if daemon.Sleep != nil {
		return daemon.Sleep(ctx, wait)
	}
	timer := time.NewTimer(wait)
	defer timer.Stop()
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-timer.C:
		return nil
	case <-daemon.Woken:
		return nil
	}
}

func KeepTheSession(places Places, accessToken string) error {
	for _, path := range places.CredentialPaths {
		if errorValue := replaceKeepingOwner(path, accessToken+"\n"); errorValue != nil {
			return fmt.Errorf("keeping the renewed session at %s: %w", path, errorValue)
		}
	}
	for _, path := range places.StagedCredentialPaths {
		errorValue := replaceKeepingOwner(path, accessToken+"\n")
		if errorValue != nil && !errors.Is(errorValue, os.ErrNotExist) {
			return fmt.Errorf("keeping the renewed session at %s: %w", path, errorValue)
		}
	}
	return keepTheSessionInTheConnection(places.ConnectionFilePath, accessToken)
}

func replaceKeepingOwner(path, contents string) error {
	information, errorValue := os.Stat(path)
	if errorValue != nil {
		return errorValue
	}
	temporary := path + ".renewing"
	if errorValue := os.WriteFile(temporary, []byte(contents), information.Mode().Perm()); errorValue != nil {
		return errorValue
	}
	if errorValue := os.Chmod(temporary, information.Mode().Perm()); errorValue != nil {
		os.Remove(temporary)
		return errorValue
	}
	if owner, isUnix := information.Sys().(*syscall.Stat_t); isUnix {
		if errorValue := os.Chown(temporary, int(owner.Uid), int(owner.Gid)); errorValue != nil {
			os.Remove(temporary)
			return errorValue
		}
	}
	return os.Rename(temporary, path)
}
