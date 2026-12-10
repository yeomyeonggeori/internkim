package admind

import (
	"context"
	"testing"
	"time"

	"github.com/emersion/go-imap/v2"
	"github.com/emersion/go-imap/v2/imapclient"
)

var quickMailWatchTiming = mailWatchTiming{
	idleRenewal:       time.Minute,
	quietPeriod:       150 * time.Millisecond,
	firstRetry:        50 * time.Millisecond,
	longestRetry:      400 * time.Millisecond,
	reconcileInterval: time.Hour,
}

type mailWatchScene struct {
	service *Service
	server  *watchedMailServer
	plane   *planeListingMailAccounts
	relay   *relayHearingMailChanges
}

func startMailWatchScene(t *testing.T, timing mailWatchTiming, mailboxes ...string) mailWatchScene {
	t.Helper()
	scene := mailWatchScene{
		server: startWatchedMailServer(t, mailboxes...),
		plane:  &planeListingMailAccounts{notifications: make(chan heardNotification, 16)},
		relay:  startRelayHearingMailChanges(t),
	}
	scene.plane.hold(watchedMailAccountAt(scene.server.address, "INBOX"))
	scene.service = newMailTestServiceOn(t, startPlaneListingMailAccounts(t, scene.plane))
	scene.service.Configuration.RelayBaseURL = scene.relay.address
	scene.service.Configuration.ServiceTokenPath = writeTestFile(t, "token-of-the-host-services")
	scene.service.mailWatchTiming = timing
	return scene
}

func (scene mailWatchScene) watch(t *testing.T) {
	t.Helper()
	ctx, stop := context.WithCancel(context.Background())
	t.Cleanup(stop)
	go scene.service.keepMailWatched(ctx)
	eventually(t, "the watcher to idle", func() bool { return scene.server.idles.Load() >= 1 })
}

func (scene mailWatchScene) reconcileAgain(t *testing.T) {
	t.Helper()
	scene.service.askForTheWatchedMailAccounts()
}

func TestANewMessageIsToldOnceToItsOwnerAlone(t *testing.T) {
	scene := startMailWatchScene(t, quickMailWatchTiming)
	scene.watch(t)

	scene.server.deliver(t, "INBOX")

	signal := scene.relay.nextSignal(t)
	if signal.MemberID != "member-1" || signal.Mailbox != "INBOX" {
		t.Fatalf("the relay was told %+v", signal)
	}
	if signal.Authorization != "Bearer token-of-the-host-services" {
		t.Fatalf("the relay was asked with %q", signal.Authorization)
	}
	scene.relay.expectQuiet(t, 4*quickMailWatchTiming.quietPeriod)
}

func TestAFlagChangeIsToldOnce(t *testing.T) {
	scene := startMailWatchScene(t, quickMailWatchTiming)
	scene.server.deliver(t, "INBOX")
	scene.watch(t)

	scene.server.change(t, "INBOX", func(client *imapclient.Client) error {
		return client.Store(imap.SeqSetNum(1), &imap.StoreFlags{Op: imap.StoreFlagsAdd, Flags: []imap.Flag{imap.FlagSeen}, Silent: true}, nil).Close()
	})

	scene.relay.nextSignal(t)
	scene.relay.expectQuiet(t, 4*quickMailWatchTiming.quietPeriod)
}

func TestAnExpungeIsToldOnce(t *testing.T) {
	scene := startMailWatchScene(t, quickMailWatchTiming)
	scene.server.deliver(t, "INBOX", imap.FlagDeleted)
	scene.watch(t)

	scene.server.change(t, "INBOX", func(client *imapclient.Client) error {
		return client.Expunge().Close()
	})

	scene.relay.nextSignal(t)
	scene.relay.expectQuiet(t, 4*quickMailWatchTiming.quietPeriod)
}

func TestIdleIsRenewedAndKeepsWatching(t *testing.T) {
	timing := quickMailWatchTiming
	timing.idleRenewal = 100 * time.Millisecond
	scene := startMailWatchScene(t, timing)
	scene.watch(t)
	eventually(t, "IDLE to be renewed twice", func() bool { return scene.server.idles.Load() >= 3 })

	scene.server.deliver(t, "INBOX")

	scene.relay.nextSignal(t)
	if accepted := scene.server.accepted.Load(); accepted != 2 {
		t.Fatalf("renewing IDLE took %d connections, where one watches and one delivers", accepted)
	}
}

func TestALostConnectionIsWatchedAgain(t *testing.T) {
	scene := startMailWatchScene(t, quickMailWatchTiming)
	scene.watch(t)

	scene.server.dropConnections()
	eventually(t, "the watcher to idle on a new connection", func() bool { return scene.server.idles.Load() >= 2 })
	scene.server.deliver(t, "INBOX")

	scene.relay.nextSignal(t)
	scene.relay.expectQuiet(t, 4*quickMailWatchTiming.quietPeriod)
}

func TestARemovedAccountIsNoLongerWatched(t *testing.T) {
	scene := startMailWatchScene(t, quickMailWatchTiming)
	scene.watch(t)

	scene.plane.hold()
	scene.reconcileAgain(t)
	eventually(t, "the watcher to let its connection go", func() bool { return scene.server.openConnections() == 0 })
	scene.server.deliver(t, "INBOX")

	scene.relay.expectQuiet(t, 4*quickMailWatchTiming.quietPeriod)
}

func TestAChangedAccountIsWatchedAsItNowIs(t *testing.T) {
	scene := startMailWatchScene(t, quickMailWatchTiming, "Archive")
	scene.watch(t)

	scene.plane.hold(watchedMailAccountAt(scene.server.address, "Archive"))
	scene.reconcileAgain(t)
	eventually(t, "the watcher to idle on the new mailbox", func() bool { return scene.server.idles.Load() >= 2 })
	scene.server.deliver(t, "INBOX")
	scene.relay.expectQuiet(t, 4*quickMailWatchTiming.quietPeriod)
	scene.server.deliver(t, "Archive")

	if signal := scene.relay.nextSignal(t); signal.Mailbox != "Archive" {
		t.Fatalf("the relay was told %+v", signal)
	}
}

func TestAServerWithoutIdleIsNotWatched(t *testing.T) {
	scene := startMailWatchScene(t, quickMailWatchTiming)
	withoutIdle := startServerWithoutIdle(t)
	scene.plane.hold(watchedMailAccountAt(withoutIdle.address, "INBOX"))
	ctx, stop := context.WithCancel(context.Background())
	t.Cleanup(stop)
	go scene.service.keepMailWatched(ctx)
	eventually(t, "the server to be asked once", func() bool { return withoutIdle.accepted.Load() == 1 })

	for range 3 {
		scene.reconcileAgain(t)
		time.Sleep(4 * quickMailWatchTiming.longestRetry)
	}

	if accepted := withoutIdle.accepted.Load(); accepted != 1 {
		t.Fatalf("a server without IDLE was dialled %d times", accepted)
	}
}
