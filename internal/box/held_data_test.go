package box

import (
	"context"
	"errors"
	"fmt"
	mathrand "math/rand"
	"os"
	"path/filepath"
	"sync/atomic"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/companyhost"
)

func servingBox(t *testing.T, epoch int64) (*fakePlane, *installs, Daemon, *int) {
	t.Helper()
	plane := &fakePlane{isClaimed: true, accessToken: "service.session.token", keepsBackups: true, lease: &Lease{Epoch: epoch}}
	recorded := &installs{}
	daemon, _ := daemonFor(t, plane, recorded)
	daemon.PackageVersion = "v0.0.2"
	runSteps(t, daemon, 1)
	if len(recorded.requests) != 1 {
		t.Fatalf("the box installed %d times", len(recorded.requests))
	}
	tookOver := 0
	daemon.TakeOver = func(context.Context, Session, Keyring) error {
		tookOver++
		return errors.Join(WithdrawHeldData(daemon.Places.StateDirectoryPath), ErrTakeOverUnderway)
	}
	return plane, recorded, daemon, &tookOver
}

func TestABoxItsCompanyConnectsAgainGoesOnWithItsOwnDataUnlessAnotherBoxServedSince(t *testing.T) {
	for _, reconnected := range []struct {
		when      string
		epoch     int64
		meanwhile func(t *testing.T, plane *fakePlane, daemon *Daemon)
		restores  bool
	}{
		{when: "it was only told so by mistake", epoch: 3},
		{when: "its company let it go and connected it again", epoch: 4},
		{when: "another box held the company in between", epoch: 5, restores: true},
		{when: "it was updated while it was let go", epoch: 4, restores: true, meanwhile: func(_ *testing.T, _ *fakePlane, daemon *Daemon) {
			daemon.PackageVersion = "v0.0.3"
		}},
		{when: "it was reset", epoch: 4, restores: true, meanwhile: func(t *testing.T, plane *fakePlane, daemon *Daemon) {
			daemon.Places.ResetRequestPath = filepath.Join(t.TempDir(), "internkim-reset")
			if errorValue := os.WriteFile(daemon.Places.ResetRequestPath, nil, 0o600); errorValue != nil {
				t.Fatal(errorValue)
			}
			runSteps(t, *daemon, 1)
		}},
	} {
		t.Run(reconnected.when, func(t *testing.T) {
			plane, recorded, daemon, tookOver := servingBox(t, 3)
			plane.isClaimed = false
			runSteps(t, daemon, 1)
			if daemon.installedCompany() != "" {
				t.Fatal("the box its company let go still counts as running it")
			}
			if reconnected.meanwhile != nil {
				reconnected.meanwhile(t, plane, &daemon)
			}

			plane.isClaimed, plane.lease = true, &Lease{Epoch: reconnected.epoch}
			runSteps(t, daemon, 1)

			if restored := *tookOver == 1; restored != reconnected.restores || len(recorded.requests) == 2 == reconnected.restores {
				t.Fatalf("took over %d times and installed %d times, want a restore: %v", *tookOver, len(recorded.requests), reconnected.restores)
			}
		})
	}
}

func TestATakeOverCutOffUnderAnotherReleaseIsNotTakenForDataThisBoxServed(t *testing.T) {
	plane, recorded, daemon, tookOver := servingBox(t, 1)
	plane.isClaimed = false
	runSteps(t, daemon, 1)

	plane.isClaimed, plane.lease = true, &Lease{Epoch: 2}
	daemon.PackageVersion = "v0.0.3"
	runSteps(t, daemon, 1)
	daemon.PackageVersion = "v0.0.2"
	runSteps(t, daemon, 1)

	if *tookOver != 2 || len(recorded.requests) != 1 {
		t.Fatalf("took over %d times and installed %d times; the take-over that was cut off had overwritten what this box held", *tookOver, len(recorded.requests))
	}
}

func TestABoxStillMarkedAsRunningStopsOnceAnotherBoxServedSince(t *testing.T) {
	plane, recorded, daemon, tookOver := servingBox(t, 1)
	stoodDown := 0
	daemon.StandDown = func() error { stoodDown++; return nil }

	plane.lease = &Lease{Epoch: 2}
	runSteps(t, daemon, 1)
	if stoodDown != 0 || *tookOver != 0 {
		t.Fatalf("a box handed the company again stood down %d times and took over %d times", stoodDown, *tookOver)
	}

	plane.lease = &Lease{Epoch: 4}
	runSteps(t, daemon, 1)
	if stoodDown != 1 || *tookOver != 1 || len(recorded.requests) != 1 {
		t.Fatalf("stood down %d times, took over %d times, installed %d times", stoodDown, *tookOver, len(recorded.requests))
	}
}

func TestABoxFromAReleaseThatNotedNothingIsTrustedUnlessItsDatabaseIsOlderThanTheLog(t *testing.T) {
	plane := &fakePlane{isClaimed: true, accessToken: "service.session.token", keepsBackups: true, lease: &Lease{Epoch: 7}}
	recorded := &installs{}
	daemon, places := daemonFor(t, plane, recorded)
	if errorValue := os.MkdirAll(places.StateDirectoryPath, 0o700); errorValue != nil {
		t.Fatal(errorValue)
	}
	if errorValue := MarkInstalledCompany(places.StateDirectoryPath, sampleCompanyID); errorValue != nil {
		t.Fatal(errorValue)
	}
	tookOver, asked, isOlder := 0, 0, false
	var unanswered error = errors.New("the database is starting")
	daemon.TakeOver = func(context.Context, Session, Keyring) error { tookOver++; return ErrTakeOverUnderway }
	daemon.DatabaseIsOlderThanTheLog = func(context.Context) (bool, error) { asked++; return isOlder, unanswered }

	runSteps(t, daemon, 1)
	if _, isNoted := daemon.heldDataOf(sampleCompanyID); isNoted || tookOver != 0 {
		t.Fatalf("noted = %v and took over %d times while the database did not answer", isNoted, tookOver)
	}

	unanswered, isOlder = nil, true
	runSteps(t, daemon, 1)
	if tookOver != 1 {
		t.Fatalf("a box whose database is older than the log took over %d times", tookOver)
	}

	if errorValue := MarkInstalledCompany(places.StateDirectoryPath, sampleCompanyID); errorValue != nil {
		t.Fatal(errorValue)
	}
	isOlder = false
	runSteps(t, daemon, 3)
	if held, _ := daemon.heldDataOf(sampleCompanyID); held.Epoch != 7 || asked != 3 || tookOver != 1 {
		t.Fatalf("noted %+v after %d questions and %d take-overs; the database is asked once, and then the note answers", held, asked, tookOver)
	}
}

func TestABoxEmptiedForAnotherCompanyWithdrawsWhatItHeldBeforeItsDataGoes(t *testing.T) {
	plane, _, daemon, _ := servingBox(t, 1)
	plane.isClaimed = false
	runSteps(t, daemon, 1)
	if errorValue := os.WriteFile(heldDataPathIn(daemon.Places.StateDirectoryPath), []byte(`{"companyID":"`+earlierCompanyID+`","epoch":1,"release":"v0.0.2"}`), 0o600); errorValue != nil {
		t.Fatal(errorValue)
	}
	daemon.CompaniesHeld = holding("", earlierCompanyID)
	daemon.ForgetEveryCompany = func() error {
		if _, isNoted := daemon.heldDataOf(earlierCompanyID); isNoted {
			t.Error("the earlier company's data was being removed while the box still noted it as whole")
		}
		return errors.New("a person's process still runs")
	}

	plane.isClaimed = true
	runSteps(t, daemon, 1)

	if _, isNoted := daemon.heldDataOf(earlierCompanyID); isNoted {
		t.Fatal("a removal that was cut short left the note that the data is whole")
	}
}

const halfWritten = -1

type sharedCompany struct {
	holder  string
	epoch   int64
	version int
}

type playedBox struct {
	name             string
	plane            *fakePlane
	daemon           Daemon
	company          *sharedCompany
	data             int
	isMember         bool
	isOff            bool
	isRestoring      bool
	runsAnEarlier    bool
	servedEpoch      int64
	servedRelease    string
	earlierReleases  int
	goesOnUnrestored int
	t                *testing.T
}

func newPlayedBox(t *testing.T, name string, company *sharedCompany) *playedBox {
	played := &playedBox{name: name, plane: &fakePlane{accessToken: name + ".session.token", keepsBackups: true}, company: company, data: halfWritten, t: t}
	daemon, places := daemonFor(t, played.plane, &installs{})
	if errorValue := os.MkdirAll(places.StateDirectoryPath, 0o700); errorValue != nil {
		t.Fatal(errorValue)
	}
	played.daemon = daemon
	played.daemon.PackageVersion = "v0.0.0"
	played.daemon.Install = played.install
	played.daemon.TakeOver = played.startTheTakeOver
	played.daemon.TakeOverIsUnderway = func() bool { return played.isRestoring }
	played.daemon.StandDown = func() error { played.isRestoring = false; return nil }
	played.daemon.FollowTheHolder = func(context.Context, Following) { played.data = halfWritten }
	played.daemon.DatabaseIsOlderThanTheLog = func(context.Context) (bool, error) { return played.data != company.version, nil }
	return played
}

func (played *playedBox) install(companyhost.Request) error {
	if played.data != played.company.version {
		played.t.Fatalf("box %s starts the company with version %d of its data at epoch %d, and the newest is %d", played.name, played.data, played.company.epoch, played.company.version)
	}
	played.goesOnUnrestored++
	return nil
}

func (played *playedBox) startTheTakeOver(context.Context, Session, Keyring) error {
	if played.isRestoring {
		return ErrTakeOverUnderway
	}
	holdsTheNewest := played.data == played.company.version && played.servedRelease == played.daemon.PackageVersion
	if holdsTheNewest && played.company.epoch <= played.servedEpoch+1 {
		played.t.Fatalf("box %s restores version %d over the same version it served under epoch %d, at epoch %d", played.name, played.data, played.servedEpoch, played.company.epoch)
	}
	played.isRestoring, played.data = true, halfWritten
	return errors.Join(WithdrawHeldData(played.daemon.Places.StateDirectoryPath), ErrTakeOverUnderway)
}

func (played *playedBox) holds() bool { return played.company.holder == played.name }

func (played *playedBox) isMarked() bool { return played.daemon.installedCompany() != "" }

func (played *playedBox) finishTheTakeOver() {
	if !played.isRestoring || played.isOff || !played.holds() {
		return
	}
	played.isRestoring, played.data = false, played.company.version
	stateDirectoryPath := played.daemon.Places.StateDirectoryPath
	errorValue := MarkInstalledCompany(stateDirectoryPath, sampleCompanyID)
	if !played.runsAnEarlier {
		errorValue = MarkInstalled(stateDirectoryPath, HeldData{CompanyID: sampleCompanyID, Epoch: played.company.epoch, Release: played.daemon.PackageVersion})
	}
	if errorValue != nil {
		played.t.Fatal(errorValue)
	}
}

func (played *playedBox) check() {
	if played.isOff {
		return
	}
	if played.runsAnEarlier {
		played.checkOnAnEarlierRelease()
	} else {
		played.showThePlane()
		runSteps(played.t, played.daemon, 1)
	}
	if played.holds() && played.isMarked() {
		played.serve()
	}
}

func (played *playedBox) showThePlane() {
	played.plane.isClaimed, played.plane.isFollower, played.plane.lease = played.isMember, !played.holds(), nil
	if played.holds() {
		played.plane.lease = &Lease{Epoch: played.company.epoch}
	}
}

func (played *playedBox) checkOnAnEarlierRelease() {
	if played.holds() {
		if !played.isMarked() && !played.isRestoring {
			played.isRestoring, played.data = true, halfWritten
		}
		return
	}
	played.isRestoring = false
	if played.isMember {
		played.data = halfWritten
	}
	if errorValue := ForgetInstalledCompany(played.daemon.Places.StateDirectoryPath); errorValue != nil {
		played.t.Fatal(errorValue)
	}
}

func (played *playedBox) serve() {
	if played.data != played.company.version {
		played.t.Fatalf("box %s serves version %d at epoch %d, and the newest is %d", played.name, played.data, played.company.epoch, played.company.version)
	}
	played.company.version++
	played.data = played.company.version
	played.servedEpoch, played.servedRelease = played.company.epoch, played.daemon.PackageVersion
	if played.runsAnEarlier {
		played.servedRelease = ""
	}
}

func (company *sharedCompany) handTo(played *playedBox) {
	company.holder = played.name
	company.epoch++
}

func TestNoBoxEverServesDataAnotherBoxWrotePast(t *testing.T) {
	var goesOnUnrestored atomic.Int64
	t.Run("worlds", func(t *testing.T) {
		for seed := int64(1); seed <= 40; seed++ {
			t.Run(fmt.Sprintf("seed %d", seed), func(t *testing.T) {
				t.Parallel()
				random := mathrand.New(mathrand.NewSource(seed))
				company := &sharedCompany{}
				boxes := []*playedBox{newPlayedBox(t, "a", company), newPlayedBox(t, "b", company)}
				for range 30 {
					play(random, boxes)
				}
				goesOnUnrestored.Add(int64(boxes[0].goesOnUnrestored + boxes[1].goesOnUnrestored))
			})
		}
	})
	if times := goesOnUnrestored.Load(); times < 30 {
		t.Fatalf("a box went on with its own data %d times in all the worlds, too few to say anything", times)
	}
}

type episode struct {
	weight  int
	isOpen  bool
	happens func()
}

func play(random *mathrand.Rand, boxes []*playedBox) {
	index := random.Intn(len(boxes))
	played, other := boxes[index], boxes[1-index]
	isOn := !played.isOff
	pick(random, []episode{
		{weight: 8, isOpen: isOn && !played.isMember, happens: func() { played.connects(); played.settles() }},
		{weight: 5, isOpen: isOn && !played.isMember, happens: func() { played.connects(); played.losesItsPower(); played.isOff = false }},
		{weight: 6, isOpen: played.isMember, happens: func() { played.isLetGo(); played.check() }},
		{weight: 3, isOpen: isOn && played.isMember, happens: func() { played.losesItsPower(); played.isLetGo() }},
		{weight: 4, isOpen: isOn && played.isMember && !played.holds(), happens: func() { other.losesItsPower(); played.check(); played.company.handTo(played); played.settles() }},
		{weight: 8, isOpen: played.isOff, happens: func() { played.isOff = false }},
		{weight: 4, isOpen: isOn && !played.runsAnEarlier, happens: func() { played.runsARelease(random.Intn(2)) }},
		{weight: 6, isOpen: isOn && played.runsAnEarlier, happens: func() { played.runsARelease(0) }},
		{weight: 1, isOpen: isOn && !played.runsAnEarlier, happens: played.runsAnEarlierRelease},
		{weight: 2, isOpen: isOn, happens: played.settles},
	})
}

func pick(random *mathrand.Rand, episodes []episode) {
	total := 0
	for _, possible := range episodes {
		if possible.isOpen {
			total += possible.weight
		}
	}
	drawn := random.Intn(total)
	for _, possible := range episodes {
		if !possible.isOpen {
			continue
		}
		if drawn < possible.weight {
			possible.happens()
			return
		}
		drawn -= possible.weight
	}
}

func (played *playedBox) connects() {
	if played.runsAnEarlier {
		played.check()
	}
	played.isMember = true
	if played.company.holder == "" {
		played.company.handTo(played)
	}
	played.check()
}

func (played *playedBox) settles() {
	played.check()
	played.finishTheTakeOver()
	played.check()
}

func (played *playedBox) losesItsPower() {
	played.isOff, played.isRestoring = true, false
}

func (played *playedBox) isLetGo() {
	played.isMember = false
	if played.holds() {
		played.company.holder = ""
	}
}

func (played *playedBox) runsARelease(which int) {
	played.isRestoring, played.runsAnEarlier = false, false
	played.daemon.PackageVersion = fmt.Sprintf("v0.%d.%d", played.earlierReleases, which)
}

func (played *playedBox) runsAnEarlierRelease() {
	played.isRestoring, played.runsAnEarlier = false, true
	played.earlierReleases++
}
