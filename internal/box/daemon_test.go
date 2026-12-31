package box

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/companyhost"
)

const (
	sampleCompanyID            = "00000000-0000-4000-8000-000000000001"
	sessionOfABoxWithNoCompany = `{"message":"this box belongs to no company yet","hasNoCompany":true}`
)

type fakePlane struct {
	isClaimed        bool
	accessToken      string
	sealedModelKey   *SealedModelKey
	payerIsStale     bool
	announcements    int
	codesAskedFor    int
	pageAddresses    []string
	claimedWith      []string
	isFollower       bool
	sealingKey       string
	sealedCompanyKey *SealedSecret
	awaiting         []string
	awaitsAdmin      bool
	handedOn         [][]SealedSecret
	ownKey           func() string
	keepsBackups     bool
	isAway           bool
	isBeingReplaced  bool
	lease            *Lease
	acknowledgments  []int64
	leaseOutcome     string
	leaseAsks        int
	isHanging        bool
	targetVersion    string
	releases         int
}

func (plane *fakePlane) sessionSealingKey() string {
	if plane.sealingKey == "" {
		return plane.ownKey()
	}
	return plane.sealingKey
}

func (plane *fakePlane) serve(t *testing.T) *httptest.Server {
	server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		switch request.URL.Path {
		case "/api/box/announce":
			plane.announcements++
			var body struct {
				WantsPairingCode     bool     `json:"wantsPairingCode"`
				PairingPageAddresses []string `json:"pairingPageAddresses"`
			}
			json.NewDecoder(request.Body).Decode(&body)
			plane.pageAddresses = body.PairingPageAddresses
			if !body.WantsPairingCode {
				writer.Write([]byte(`{"isClaimed":false}`))
				return
			}
			plane.codesAskedFor++
			json.NewEncoder(writer).Encode(map[string]any{
				"isClaimed":            false,
				"pairingCode":          "ABCD-EFGH",
				"pairingCodeExpiresAt": time.Now().Add(15 * time.Minute).UTC().Format(time.RFC3339Nano),
			})
		case "/api/box/claim":
			var body map[string]string
			json.NewDecoder(request.Body).Decode(&body)
			plane.claimedWith = append(plane.claimedWith, body["connectionKey"])
			plane.isClaimed = true
			writer.Write([]byte(`{"companyID":"` + sampleCompanyID + `"}`))
		case "/api/box/lease":
			plane.leaseAsks++
			json.NewEncoder(writer).Encode(LeaseClaim{Outcome: plane.leaseOutcome})
		case "/api/box/session":
			var asked struct {
				AcknowledgedLeaseTransition *int64 `json:"acknowledgedLeaseTransition"`
			}
			json.NewDecoder(request.Body).Decode(&asked)
			if asked.AcknowledgedLeaseTransition != nil {
				plane.acknowledgments = append(plane.acknowledgments, *asked.AcknowledgedLeaseTransition)
			}
			if plane.isHanging {
				io.Copy(io.Discard, request.Body)
				<-request.Context().Done()
				return
			}
			if plane.isAway {
				http.Error(writer, "the central plane is out of reach", http.StatusServiceUnavailable)
				return
			}
			if plane.isBeingReplaced {
				http.Error(writer, "<!DOCTYPE html><title>404</title>", http.StatusNotFound)
				return
			}
			if !plane.isClaimed {
				http.Error(writer, sessionOfABoxWithNoCompany, http.StatusNotFound)
				return
			}
			json.NewEncoder(writer).Encode(sessionAsTheWebSendsIt{RestartsToFollowTheModelPayer: plane.payerIsStale, Session: Session{
				Configuration: Configuration{
					SchemaVersion: 1,
					AppURL:        "https://intern.example.test",
					Company:       companyhost.Company{ID: sampleCompanyID, Name: "샘플 회사", Slug: "sample"},
					CentralPlane:  companyhost.CentralPlane{ProjectURL: "https://project.example.test", PublishableKey: "publishable"},
					GatewayURL:    "wss://gateway.example.test",
				},
				Session:               HostSession{CompanyID: sampleCompanyID, AccessToken: plane.accessToken, ExpiresAt: time.Now().Add(time.Hour).Unix()},
				HoldsTheCompany:       !plane.isFollower,
				SealingKey:            plane.sessionSealingKey(),
				SealedCompanyKey:      plane.sealedCompanyKey,
				SealedModelKey:        plane.sealedModelKey,
				AwaitingCompanyKey:    plane.awaiting,
				AwaitsAnAdministrator: plane.awaitsAdmin,
				KeepsBackups:          plane.keepsBackups,
				Lease:                 plane.lease,
				TargetVersion:         plane.targetVersion,
			}})
		case "/api/box/release":
			plane.releases++
			plane.isClaimed = false
			writer.Write([]byte(`{"wasClaimed":true}`))
		case "/api/box/company-key":
			var body struct {
				SealedKeys []SealedSecret `json:"sealedKeys"`
			}
			json.NewDecoder(request.Body).Decode(&body)
			plane.handedOn = append(plane.handedOn, body.SealedKeys)
			plane.awaiting = nil
			writer.Write([]byte(`{}`))
		default:
			t.Errorf("unexpected request to %s", request.URL.Path)
		}
	}))
	t.Cleanup(server.Close)
	return server
}

type installs struct{ requests []companyhost.Request }

func (recorded *installs) install(request companyhost.Request) error {
	recorded.requests = append(recorded.requests, request)
	return nil
}

func daemonFor(t *testing.T, plane *fakePlane, recorded *installs) (Daemon, Places) {
	t.Helper()
	root := t.TempDir()
	places := Places{
		StateDirectoryPath:        filepath.Join(root, "box"),
		ConnectionFilePath:        filepath.Join(root, "current", "connection.json"),
		CredentialPaths:           []string{filepath.Join(root, "agent-key"), filepath.Join(root, "relay-agent-key")},
		ModelKeyPath:              filepath.Join(root, "openrouter-key"),
		CompanyStateDirectoryPath: func(companyID string) string { return filepath.Join(root, "companies", companyID) },
	}
	plane.ownKey = func() string { return identityOf(t, places).EncryptionPublicKey() }
	return Daemon{Client: Client{AppURL: plane.serve(t).URL}, Places: places, Install: recorded.install}, places
}

func runSteps(t *testing.T, daemon Daemon, steps int) {
	t.Helper()
	taken := 0
	daemon.Sleep = func(ctx context.Context, wait time.Duration) error {
		taken++
		if taken >= steps {
			return context.Canceled
		}
		return nil
	}
	if errorValue := daemon.Run(context.Background()); errorValue != nil {
		t.Fatal(errorValue)
	}
}

func sealTo(t *testing.T, identity Identity, modelKey string) *SealedModelKey {
	t.Helper()
	sealed := sealSecretTo(t, identity, modelKey, ModelKeyPurpose(sampleCompanyID, identity.EncryptionPublicKey()))
	return &SealedModelKey{Version: sealed.Version, Recipient: sealed.Recipient, Enc: sealed.Enc, Ciphertext: sealed.Ciphertext}
}

func identityOf(t *testing.T, places Places) Identity {
	t.Helper()
	identity, errorValue := LoadOrCreateIdentity(filepath.Join(places.StateDirectoryPath, "identity.json"))
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	return identity
}

func TestAnUnclaimedBoxKeepsAnnouncingAndInstallsNothing(t *testing.T) {
	plane := &fakePlane{}
	recorded := &installs{}
	daemon, _ := daemonFor(t, plane, recorded)

	runSteps(t, daemon, 3)

	if plane.announcements != 3 || len(recorded.requests) != 0 {
		t.Fatalf("announcements = %d, installs = %d", plane.announcements, len(recorded.requests))
	}
}

func TestAnEmptyBoxAsksForACodeOnlyWhileItHoldsNoLiveOne(t *testing.T) {
	plane := &fakePlane{}
	daemon, places := daemonFor(t, plane, &installs{})

	runSteps(t, daemon, 3)

	shown, isLive, errorValue := ShownPairingCode(places.StateDirectoryPath, time.Now())
	if errorValue != nil || !isLive || shown.Code != "ABCD-EFGH" {
		t.Fatalf("shown = %+v, live = %v, error = %v", shown, isLive, errorValue)
	}
	if plane.codesAskedFor != 1 {
		t.Fatalf("asked for a code %d times in three announcements", plane.codesAskedFor)
	}

	daemon.Now = func() time.Time { return time.Now().Add(16 * time.Minute) }
	runSteps(t, daemon, 1)

	if plane.codesAskedFor != 2 {
		t.Fatalf("an expired code was not replaced: asked %d times", plane.codesAskedFor)
	}
}

func TestAnEmptyBoxShowsItsCodeOnItsNetworkUntilItIsClaimed(t *testing.T) {
	plane := &fakePlane{}
	daemon, _ := daemonFor(t, plane, &installs{})
	daemon.Places.PairingPageListenAddress = "127.0.0.1:0"
	pageAddress := ""
	taken := 0
	daemon.Sleep = func(ctx context.Context, wait time.Duration) error {
		taken++
		if taken == 1 {
			if len(plane.pageAddresses) == 0 {
				t.Fatal("the box announced no local page")
			}
			port := plane.pageAddresses[0][strings.LastIndex(plane.pageAddresses[0], ":")+1:]
			pageAddress = "http://127.0.0.1:" + strings.TrimSuffix(port, "/") + "/"
			fingerprint := identityOf(t, daemon.Places)
			if shown := pageText(t, pageAddress); !strings.Contains(shown, "ABCD-EFGH") ||
				!strings.Contains(shown, "…"+fingerprint.PublicKey()[len(fingerprint.PublicKey())-4:]) {
				t.Fatalf("the local page shows %q", shown)
			}
			plane.isClaimed = true
			plane.accessToken = "header.claims.signature"
			return nil
		}
		return context.Canceled
	}
	if errorValue := daemon.Run(context.Background()); errorValue != nil {
		t.Fatal(errorValue)
	}

	if _, errorValue := http.Get(pageAddress); errorValue == nil {
		t.Fatal("a claimed box still answers on its network")
	}
}

func TestAReleasedBoxAsksForACodeAndShowsItAgain(t *testing.T) {
	plane := &fakePlane{isClaimed: true, accessToken: "header.claims.signature"}
	daemon, _ := daemonFor(t, plane, &installs{})
	daemon.Places.PairingPageListenAddress = "127.0.0.1:0"
	taken := 0
	daemon.Sleep = func(ctx context.Context, wait time.Duration) error {
		taken++
		switch taken {
		case 1:
			plane.isClaimed = false
			return nil
		case 2:
			return nil
		default:
			return context.Canceled
		}
	}
	if errorValue := daemon.Run(context.Background()); errorValue != nil {
		t.Fatal(errorValue)
	}

	if plane.codesAskedFor == 0 || len(plane.pageAddresses) == 0 {
		t.Fatalf("a released box asked for %d codes and showed its page at %v", plane.codesAskedFor, plane.pageAddresses)
	}
}

func pageText(t *testing.T, address string) string {
	t.Helper()
	response, errorValue := http.Get(address)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	defer response.Body.Close()
	document, errorValue := io.ReadAll(response.Body)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	return string(document)
}

func TestAClaimedBoxShowsNoCode(t *testing.T) {
	plane := &fakePlane{}
	daemon, places := daemonFor(t, plane, &installs{})
	runSteps(t, daemon, 1)

	plane.isClaimed = true
	plane.accessToken = "header.claims.signature"
	runSteps(t, daemon, 1)

	if _, isLive, errorValue := ShownPairingCode(places.StateDirectoryPath, time.Now()); errorValue != nil || isLive {
		t.Fatalf("a claimed box still shows a code: live = %v, error = %v", isLive, errorValue)
	}
}

func TestAClaimedBoxWhoseCompanyBroughtNoModelKeyInstallsWithoutOne(t *testing.T) {
	plane := &fakePlane{isClaimed: true, accessToken: "header.claims.signature"}
	recorded := &installs{}
	daemon, _ := daemonFor(t, plane, recorded)

	runSteps(t, daemon, 1)

	if plane.announcements != 0 || len(recorded.requests) != 1 || recorded.requests[0].ModelKey != "" {
		t.Fatalf("announcements = %d, installs = %+v", plane.announcements, recorded.requests)
	}
}

func TestAModelKeyGivenAfterAKeylessInstallStartsTheServicesAgainOnce(t *testing.T) {
	plane := &fakePlane{isClaimed: true, accessToken: "header.claims.signature"}
	recorded := &installs{}
	daemon, places := daemonFor(t, plane, recorded)
	restarts := 0
	daemon.RestartServices = func() error {
		restarts++
		return nil
	}
	runSteps(t, daemon, 1)
	writeCredentialFiles(t, places)

	plane.sealedModelKey = sealTo(t, identityOf(t, places), "sk-or-v1-later")
	runSteps(t, daemon, 1)
	runSteps(t, daemon, 1)

	requireFile(t, places.ModelKeyPath, "sk-or-v1-later\n", 0o600)
	if len(recorded.requests) != 1 || restarts != 1 {
		t.Fatalf("installs = %d, restarts = %d; a new key must restart the services once and an unchanged one never", len(recorded.requests), restarts)
	}
}

func TestAModelKeyTheCompanyRemovesIsTakenBackFromTheBoxOnce(t *testing.T) {
	for _, isGivenAtInstall := range []bool{true, false} {
		plane := &fakePlane{isClaimed: true, accessToken: "header.claims.signature"}
		daemon, places := daemonFor(t, plane, &installs{})
		restarts := 0
		daemon.RestartServices = func() error {
			restarts++
			return nil
		}
		if isGivenAtInstall {
			plane.sealedModelKey = sealTo(t, identityOf(t, places), "sk-or-v1-sample")
		}
		runSteps(t, daemon, 1)
		writeCredentialFiles(t, places)
		plane.sealedModelKey = sealTo(t, identityOf(t, places), "sk-or-v1-sample")
		runSteps(t, daemon, 1)
		requireFile(t, places.ModelKeyPath, "sk-or-v1-sample\n", 0o600)
		restartsWhileHeld := restarts

		plane.sealedModelKey = nil
		runSteps(t, daemon, 1)
		runSteps(t, daemon, 1)

		if _, errorValue := os.Stat(places.ModelKeyPath); !errors.Is(errorValue, os.ErrNotExist) {
			t.Fatalf("given at install %v: the company removed its key and the box still holds it: %v", isGivenAtInstall, errorValue)
		}
		if restarts != restartsWhileHeld+1 {
			t.Fatalf("given at install %v: restarts = %d after %d; taking the key back must restart the services once", isGivenAtInstall, restarts, restartsWhileHeld)
		}
	}
}

// The web still tells an older box to restart when its payer changed; this
// box's capabilityd follows the payer itself, so the flag must change nothing.
type sessionAsTheWebSendsIt struct {
	Session
	RestartsToFollowTheModelPayer bool `json:"restartsToFollowTheModelPayer"`
}

func TestAServiceBoxKeepsItsServicesRunningWhenThePlaneSaysItsPayerIsStale(t *testing.T) {
	plane := &fakePlane{isClaimed: true, accessToken: "header.claims.signature"}
	daemon, places := daemonFor(t, plane, &installs{})
	restarts := 0
	daemon.RestartServices = func() error {
		restarts++
		return nil
	}
	runSteps(t, daemon, 1)
	writeCredentialFiles(t, places)
	runSteps(t, daemon, 1)

	plane.payerIsStale = true
	runSteps(t, daemon, 1)
	plane.payerIsStale = false
	runSteps(t, daemon, 1)

	if restarts != 0 {
		t.Fatalf("restarts = %d; capabilityd follows a changed payer while the services run, so the box restarts nothing for it", restarts)
	}
}

func TestARestartThatFailedIsTriedAgainAtTheNextCheck(t *testing.T) {
	plane := &fakePlane{isClaimed: true, accessToken: "header.claims.signature"}
	daemon, places := daemonFor(t, plane, &installs{})
	runSteps(t, daemon, 1)
	writeCredentialFiles(t, places)
	restarts := 0
	daemon.RestartServices = func() error {
		restarts++
		if restarts == 1 {
			return errors.New("a unit did not start")
		}
		return nil
	}

	plane.sealedModelKey = sealTo(t, identityOf(t, places), "sk-or-v1-later")
	runSteps(t, daemon, 1)
	runSteps(t, daemon, 1)
	runSteps(t, daemon, 1)

	if restarts != 2 {
		t.Fatalf("restarts = %d; a failed restart must be tried again, and only until it succeeds", restarts)
	}
}

func writeCredentialFiles(t *testing.T, places Places) {
	t.Helper()
	for _, path := range places.CredentialPaths {
		if errorValue := os.WriteFile(path, []byte("installed\n"), 0o640); errorValue != nil {
			t.Fatal(errorValue)
		}
	}
}

func TestARenewalRewritesTheStagedCopiesThatExistAndSkipsTheOnesNotStagedYet(t *testing.T) {
	plane := &fakePlane{isClaimed: true, accessToken: "first.session.token"}
	recorded := &installs{}
	daemon, places := daemonFor(t, plane, recorded)
	stagedPath := filepath.Join(t.TempDir(), "staged-agent-key")
	daemon.Places.StagedCredentialPaths = []string{filepath.Join(t.TempDir(), "not-staged-yet"), stagedPath}
	runSteps(t, daemon, 1)
	for _, path := range append([]string{stagedPath}, places.CredentialPaths...) {
		if errorValue := os.WriteFile(path, []byte("installed\n"), 0o440); errorValue != nil {
			t.Fatal(errorValue)
		}
	}

	plane.accessToken = "second.session.token"
	runSteps(t, daemon, 1)

	requireFile(t, stagedPath, "second.session.token\n", 0o440)
	for _, path := range places.CredentialPaths {
		requireFile(t, path, "second.session.token\n", 0o440)
	}
}

func TestAClaimedBoxInstallsOnceThenKeepsItsSessionFresh(t *testing.T) {
	plane := &fakePlane{isClaimed: true, accessToken: "first.session.token"}
	recorded := &installs{}
	daemon, places := daemonFor(t, plane, recorded)
	plane.sealedModelKey = sealTo(t, identityOf(t, places), "sk-or-v1-sample")
	runSteps(t, daemon, 1)
	if len(recorded.requests) != 1 {
		t.Fatalf("installs = %d", len(recorded.requests))
	}
	installed := recorded.requests[0]
	if installed.Connection.AgentKey != "first.session.token" || installed.ModelKey != "sk-or-v1-sample" || installed.Connection.Company.ID != sampleCompanyID {
		t.Fatalf("installed %+v", installed)
	}
	for _, path := range append([]string{places.ModelKeyPath}, places.CredentialPaths...) {
		if errorValue := os.WriteFile(path, []byte("installed\n"), 0o640); errorValue != nil {
			t.Fatal(errorValue)
		}
	}

	plane.accessToken = "second.session.token"
	runSteps(t, daemon, 1)

	if len(recorded.requests) != 1 {
		t.Fatalf("a renewal reinstalled the server: installs = %d", len(recorded.requests))
	}
	for _, path := range places.CredentialPaths {
		requireFile(t, path, "second.session.token\n", 0o640)
	}
	requireFile(t, places.ModelKeyPath, "sk-or-v1-sample\n", 0o640)
}

func requireFile(t *testing.T, path, contents string, mode os.FileMode) {
	t.Helper()
	document, errorValue := os.ReadFile(path)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	information, errorValue := os.Stat(path)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	if string(document) != contents || information.Mode().Perm() != mode {
		t.Fatalf("%s = %q mode %o, want %q mode %o", path, document, information.Mode().Perm(), contents, mode)
	}
}

func TestAConnectionFileClaimsThisComputerAndInstallsFromItsSession(t *testing.T) {
	plane := &fakePlane{accessToken: "file.session.token"}
	recorded := &installs{}
	daemon, _ := daemonFor(t, plane, recorded)

	if _, errorValue := daemon.InstallWithConnectionFile(context.Background(), "connection-file-key", "sk-or-v1-typed", askNobodyForAModelKey); errorValue != nil {
		t.Fatal(errorValue)
	}

	if len(plane.claimedWith) != 1 || plane.claimedWith[0] != "connection-file-key" {
		t.Fatalf("claimed with %v", plane.claimedWith)
	}
	if len(recorded.requests) != 1 || recorded.requests[0].Connection.AgentKey != "file.session.token" || recorded.requests[0].ModelKey != "sk-or-v1-typed" {
		t.Fatalf("installed %+v", recorded.requests)
	}
}

func TestAConnectionFileThatJoinsAServedCompanyStandsByAndInstallsNothing(t *testing.T) {
	plane := &fakePlane{accessToken: "file.session.token", isFollower: true}
	recorded := &installs{}
	daemon, places := daemonFor(t, plane, recorded)

	part, errorValue := daemon.InstallWithConnectionFile(context.Background(), "connection-file-key", "sk-or-v1-typed", askNobodyForAModelKey)
	if errorValue != nil {
		t.Fatal(errorValue)
	}

	if part != FollowsTheHolder || len(recorded.requests) != 0 {
		t.Fatalf("this computer %s the company, installs = %d; a follower starts no second copy of the company beside the box that holds it", part, len(recorded.requests))
	}
	if installed := installedCompanyIn(places.StateDirectoryPath); installed != "" {
		t.Fatalf("a follower is marked as having installed %q", installed)
	}

	writeConnectionFile(t, places.ConnectionFilePath, sampleConnectionDocument(t))
	runSteps(t, daemon, 1)
}

func TestAConnectionFileForACompanyThatKeepsABackupLeavesItToTheBoxServiceToBringBack(t *testing.T) {
	plane := &fakePlane{accessToken: "file.session.token", keepsBackups: true}
	recorded := &installs{}
	daemon, places := daemonFor(t, plane, recorded)
	tookOver := 0
	daemon.TakeOver = func(context.Context, Session, Keyring) error {
		tookOver++
		return ErrTakeOverUnderway
	}

	part, errorValue := daemon.InstallWithConnectionFile(context.Background(), "connection-file-key", "sk-or-v1-typed", askNobodyForAModelKey)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	if part != RestoresTheCompany || len(recorded.requests) != 0 || installedCompanyIn(places.StateDirectoryPath) != "" {
		t.Fatalf("this computer %s the company, installs = %d, marked as running %q; a company that keeps a backup is never started empty", part, len(recorded.requests), installedCompanyIn(places.StateDirectoryPath))
	}

	runSteps(t, daemon, 1)
	if tookOver != 1 || len(recorded.requests) != 0 {
		t.Fatalf("the box service took over %d times and installed %d times", tookOver, len(recorded.requests))
	}
}

func TestAConnectionFileInstallsInPlaceOnlyOverTheNewestDataOfACompanyThatKeepsABackup(t *testing.T) {
	unanswered := errors.New("the database is starting")
	for _, computer := range []struct {
		which      string
		isMarked   bool
		noted      *HeldData
		isOlder    bool
		unanswered error
		part       ClaimedPart
	}{
		{which: "it runs the company from a release that noted nothing", isMarked: true, part: ServesTheCompany},
		{which: "it runs the company on a database older than the log", isMarked: true, isOlder: true, part: RestoresTheCompany},
		{which: "it runs the company and its database does not answer", isMarked: true, unanswered: unanswered},
		{which: "it runs the company and another box served since", isMarked: true, noted: &HeldData{Epoch: 5, Release: "v0.0.2"}, part: RestoresTheCompany},
		{which: "it was let go and nothing overwrote its data", noted: &HeldData{Epoch: 6, Release: "v0.0.2"}, part: ServesTheCompany},
		{which: "it was let go by a release that noted nothing", part: RestoresTheCompany},
	} {
		t.Run(computer.which, func(t *testing.T) {
			plane := &fakePlane{accessToken: "file.session.token", keepsBackups: true, lease: &Lease{Epoch: 7}}
			recorded := &installs{}
			daemon, places := daemonFor(t, plane, recorded)
			daemon.PackageVersion = "v0.0.2"
			daemon.CompaniesHeld = holding(sampleCompanyID, sampleCompanyID)
			daemon.DatabaseIsOlderThanTheLog = func(context.Context) (bool, error) { return computer.isOlder, computer.unanswered }
			identityOf(t, places)
			if computer.isMarked {
				if errorValue := MarkInstalledCompany(places.StateDirectoryPath, sampleCompanyID); errorValue != nil {
					t.Fatal(errorValue)
				}
			}
			if computer.noted != nil {
				computer.noted.CompanyID = sampleCompanyID
				if errorValue := computer.noted.keep(places.StateDirectoryPath); errorValue != nil {
					t.Fatal(errorValue)
				}
			}

			part, errorValue := daemon.InstallWithConnectionFile(context.Background(), "connection-file-key", "sk-or-v1-typed", askNobodyForAModelKey)

			if !errors.Is(errorValue, computer.unanswered) || part != computer.part {
				t.Fatalf("this computer %s the company, want it to %s it: %v", part, computer.part, errorValue)
			}
			installs := recorded.requests
			if isInstalled := len(installs) == 1 && installs[0].ModelKey == "sk-or-v1-typed"; isInstalled != (part == ServesTheCompany) {
				t.Fatalf("this computer %s the company, installed %+v", part, installs)
			}
		})
	}
}

func TestAConnectionFileAsksForTheModelKeyOnlyThroughTheInstall(t *testing.T) {
	plane := &fakePlane{accessToken: "file.session.token"}
	recorded := &installs{}
	daemon, _ := daemonFor(t, plane, recorded)
	asked := 0
	prompt := func() (string, error) {
		asked++
		return "sk-or-v1-asked", nil
	}

	if _, errorValue := daemon.InstallWithConnectionFile(context.Background(), "connection-file-key", "", prompt); errorValue != nil {
		t.Fatal(errorValue)
	}

	if asked != 0 || len(recorded.requests) != 1 {
		t.Fatalf("asked %d times before the install, installs = %d", asked, len(recorded.requests))
	}
	answer, errorValue := recorded.requests[0].PromptForModelKey()
	if errorValue != nil || answer != "sk-or-v1-asked" || asked != 1 {
		t.Fatalf("the install asks %q (%v) after %d prompts; it asks the person only when the computer keeps no key", answer, errorValue, asked)
	}
}

func TestABoxRemembersTheAppOfTheCompanyThatClaimedIt(t *testing.T) {
	claimedByCode := &fakePlane{isClaimed: true, accessToken: "header.claims.signature"}
	daemon, places := daemonFor(t, claimedByCode, &installs{})
	if RememberedAppURL(places.StateDirectoryPath) != "" {
		t.Fatal("an unclaimed box remembers an app")
	}
	runSteps(t, daemon, 1)
	if remembered := RememberedAppURL(places.StateDirectoryPath); remembered != "https://intern.example.test" {
		t.Fatalf("a box claimed by its code remembers %q", remembered)
	}

	claimedByFile := &fakePlane{accessToken: "file.session.token"}
	daemon, places = daemonFor(t, claimedByFile, &installs{})
	if _, errorValue := daemon.InstallWithConnectionFile(context.Background(), "connection-file-key", "sk-or-v1-typed", askNobodyForAModelKey); errorValue != nil {
		t.Fatal(errorValue)
	}
	if remembered := RememberedAppURL(places.StateDirectoryPath); remembered != "https://intern.example.test" {
		t.Fatalf("a computer connected by a file remembers %q", remembered)
	}
}

func TestAComputerInstalledFromAFileKeepsRenewingWithNoSealedModelKey(t *testing.T) {
	plane := &fakePlane{accessToken: "file.session.token"}
	recorded := &installs{}
	daemon, places := daemonFor(t, plane, recorded)
	if _, errorValue := daemon.InstallWithConnectionFile(context.Background(), "connection-file-key", "sk-or-v1-typed", askNobodyForAModelKey); errorValue != nil {
		t.Fatal(errorValue)
	}
	for _, path := range append([]string{places.ModelKeyPath}, places.CredentialPaths...) {
		if errorValue := os.WriteFile(path, []byte("installed\n"), 0o640); errorValue != nil {
			t.Fatal(errorValue)
		}
	}

	plane.accessToken = "renewed.session.token"
	runSteps(t, daemon, 1)

	for _, path := range places.CredentialPaths {
		requireFile(t, path, "renewed.session.token\n", 0o640)
	}
	requireFile(t, places.ModelKeyPath, "installed\n", 0o640)
}

func installingTheCompanyFiles(t *testing.T, places Places, recorded *installs) func(companyhost.Request) error {
	return func(request companyhost.Request) error {
		writeConnectionFile(t, places.ConnectionFilePath, sampleConnectionDocument(t))
		for _, path := range places.CredentialPaths {
			if errorValue := os.WriteFile(path, []byte(request.Connection.AgentKey+"\n"), 0o640); errorValue != nil {
				t.Fatal(errorValue)
			}
		}
		return recorded.install(request)
	}
}

func TestAComputerItsConnectionFileClaimedRunsAsABox(t *testing.T) {
	plane := &fakePlane{accessToken: "file.session.token"}
	recorded := &installs{}
	daemon, places := daemonFor(t, plane, recorded)
	writeConnectionFile(t, places.ConnectionFilePath, sampleConnectionDocument(t))
	daemon.Install = installingTheCompanyFiles(t, places, recorded)
	if _, errorValue := daemon.InstallWithConnectionFile(context.Background(), "connection-file-key", "sk-or-v1-typed", askNobodyForAModelKey); errorValue != nil {
		t.Fatal(errorValue)
	}

	plane.accessToken = "renewed.session.token"
	runSteps(t, daemon, 2)

	if len(recorded.requests) != 1 {
		t.Fatalf("installs = %d; the box keeps the company it installed", len(recorded.requests))
	}
	for _, path := range places.CredentialPaths {
		requireFile(t, path, "renewed.session.token\n", 0o640)
	}
}

func TestAComputerClaimedByItsConnectionFileRunsAsABoxThoughItsInstallWasCutShort(t *testing.T) {
	plane := &fakePlane{accessToken: "file.session.token"}
	recorded := &installs{}
	daemon, places := daemonFor(t, plane, recorded)
	writeConnectionFile(t, places.ConnectionFilePath, sampleConnectionDocument(t))
	cutShort := daemon
	cutShort.Install = func(companyhost.Request) error { return errors.New("the power went out") }
	if _, errorValue := cutShort.InstallWithConnectionFile(context.Background(), "connection-file-key", "sk-or-v1-typed", askNobodyForAModelKey); errorValue == nil {
		t.Fatal("an install cut short reported success")
	}

	daemon.Install = installingTheCompanyFiles(t, places, recorded)
	plane.accessToken = "renewed.session.token"
	runSteps(t, daemon, 2)

	if len(recorded.requests) != 1 || daemon.installedCompany() != sampleCompanyID {
		t.Fatalf("installs = %d, installed company = %q; the file was spent, so only the box can bring the company back", len(recorded.requests), daemon.installedCompany())
	}
	for _, path := range places.CredentialPaths {
		requireFile(t, path, "renewed.session.token\n", 0o640)
	}
}

func TestAnEmptyBoxGetsOnlineBeforeItAnnounces(t *testing.T) {
	plane := &fakePlane{}
	recorded := &installs{}
	daemon, _ := daemonFor(t, plane, recorded)
	announcementsWhenAsked := -1
	daemon.GetOnline = func(context.Context, string, bool) error {
		announcementsWhenAsked = plane.announcements
		return nil
	}
	runSteps(t, daemon, 1)
	if announcementsWhenAsked != 0 {
		t.Fatalf("the box was asked to get online after %d announcements, want before the first", announcementsWhenAsked)
	}
}

func TestAnEmptyBoxIsNamedForNoCompanyBeforeItAnnounces(t *testing.T) {
	plane := &fakePlane{}
	recorded := &installs{}
	daemon, _ := daemonFor(t, plane, recorded)
	namedFor := []string{}
	announcementsWhenNamed := -1
	daemon.NameHost = func(ctx context.Context, companySlug string) error {
		namedFor = append(namedFor, companySlug)
		announcementsWhenNamed = plane.announcements
		return nil
	}
	runSteps(t, daemon, 1)
	if len(namedFor) != 1 || namedFor[0] != "" {
		t.Fatalf("an empty box was named for %q, want once for no company", namedFor)
	}
	if announcementsWhenNamed != 0 {
		t.Fatalf("the box was named after %d announcements, want before the first so it announces its new name", announcementsWhenNamed)
	}
}

func TestAClaimedBoxIsNamedForItsCompany(t *testing.T) {
	plane := &fakePlane{isClaimed: true, accessToken: "first.session.token"}
	recorded := &installs{}
	daemon, places := daemonFor(t, plane, recorded)
	plane.sealedModelKey = sealTo(t, identityOf(t, places), "sk-or-v1-sample")
	namedFor := []string{}
	daemon.NameHost = func(ctx context.Context, companySlug string) error {
		namedFor = append(namedFor, companySlug)
		return nil
	}
	runSteps(t, daemon, 1)
	if len(namedFor) != 1 || namedFor[0] != "sample" {
		t.Fatalf("a claimed box was named for %q, want its company's slug sample", namedFor)
	}
}

func offlineBoxWithACompany(t *testing.T, isOnANetwork bool) (Daemon, *int) {
	t.Helper()
	plane := &fakePlane{}
	recorded := &installs{}
	daemon, places := daemonFor(t, plane, recorded)
	if errorValue := os.MkdirAll(places.StateDirectoryPath, 0o700); errorValue != nil {
		t.Fatal(errorValue)
	}
	if errorValue := os.WriteFile(filepath.Join(places.StateDirectoryPath, companyMarkerFileName), []byte(sampleCompanyID+"\n"), 0o600); errorValue != nil {
		t.Fatal(errorValue)
	}
	daemon.Client = Client{AppURL: "http://127.0.0.1:1"}
	daemon.IsOnANetwork = func(context.Context) bool { return isOnANetwork }
	attempts := 0
	daemon.GetOnline = func(context.Context, string, bool) error {
		attempts++
		return nil
	}
	return daemon, &attempts
}

func TestABoxThatHasACompanyGetsOnlineWhereItKnowsNoNetwork(t *testing.T) {
	daemon, attempts := offlineBoxWithACompany(t, false)
	runSteps(t, daemon, 2)
	if *attempts < 2 {
		t.Fatalf("a box with a company and no network tried to get online %d times, want once at start and again after the plane was unreachable", *attempts)
	}
}

func TestABoxThatHasACompanyKeepsItsNetworkWhileTheInternetIsDown(t *testing.T) {
	daemon, attempts := offlineBoxWithACompany(t, true)
	runSteps(t, daemon, 2)
	if *attempts != 0 {
		t.Fatalf("a box with a company still on its network opened the setup network %d times, want never", *attempts)
	}
}

func TestAnEmptyBoxThatLosesItsNetworkTriesToGetOnlineAgain(t *testing.T) {
	plane := &fakePlane{}
	recorded := &installs{}
	daemon, _ := daemonFor(t, plane, recorded)
	daemon.Client = Client{AppURL: "http://127.0.0.1:1"}
	attempts := 0
	daemon.GetOnline = func(context.Context, string, bool) error {
		attempts++
		return nil
	}
	runSteps(t, daemon, 2)
	if attempts < 2 {
		t.Fatalf("the box tried to get online %d times, want once at start and again after the plane was unreachable", attempts)
	}
}

func TestASessionSaysWhetherTheBoxHoldsTheCompany(t *testing.T) {
	answers := []struct {
		body            string
		holdsTheCompany bool
	}{
		{`{"holdsTheCompany":true}`, true},
		{`{"holdsTheCompany":false}`, false},
		{`{}`, false},
	}
	for _, answer := range answers {
		server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, _ *http.Request) {
			writer.Write([]byte(answer.body))
		}))

		session, isClaimed, errorValue := Client{AppURL: server.URL}.Session(context.Background(), freshTestIdentity(t), "", nil)
		server.Close()

		if errorValue != nil || !isClaimed {
			t.Fatalf("%s: claimed = %v, error = %v", answer.body, isClaimed, errorValue)
		}
		if session.HoldsTheCompany != answer.holdsTheCompany {
			t.Errorf("%s: holds the company = %v, want %v", answer.body, session.HoldsTheCompany, answer.holdsTheCompany)
		}
	}
}

type heldInstalls struct {
	entered chan companyhost.Request
	release chan struct{}
}

func (held heldInstalls) install(request companyhost.Request) error {
	held.entered <- request
	<-held.release
	return nil
}

func TestTheBoxServiceInstallsNothingWhileAConnectionFileInstalls(t *testing.T) {
	plane := &fakePlane{isClaimed: true, accessToken: "file.session.token"}
	held := heldInstalls{entered: make(chan companyhost.Request, 2), release: make(chan struct{})}
	commandLine, _ := daemonFor(t, plane, &installs{})
	commandLine.Install = held.install
	service := commandLine
	service.Sleep = func(context.Context, time.Duration) error { return context.Canceled }

	commandLineEnded := make(chan error, 1)
	go func() {
		_, errorValue := commandLine.InstallWithConnectionFile(context.Background(), "connection-file-key", "sk-or-v1-typed", askNobodyForAModelKey)
		commandLineEnded <- errorValue
	}()
	<-held.entered
	serviceEnded := make(chan error, 1)
	go func() { serviceEnded <- service.Run(context.Background()) }()

	select {
	case <-held.entered:
		t.Fatal("the box service began a second install of the company while the connection file's was still running")
	case <-time.After(500 * time.Millisecond):
	}
	close(held.release)
	for _, ended := range []chan error{commandLineEnded, serviceEnded} {
		if errorValue := <-ended; errorValue != nil {
			t.Fatal(errorValue)
		}
	}
	if len(held.entered) != 0 {
		t.Fatal("the box service installed the company again once the connection file had installed it")
	}
}
