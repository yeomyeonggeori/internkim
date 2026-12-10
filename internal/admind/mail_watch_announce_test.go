package admind

import (
	"context"
	"sync"
	"testing"
	"time"
)

func startAnnouncingMailWatchScene(t *testing.T) mailWatchScene {
	t.Helper()
	scene := startMailWatchScene(t, quickMailWatchTiming)
	scene.service.Configuration.MailNotifyEnabled = true
	return scene
}

func (scene mailWatchScene) waitForTheFirstMark(t *testing.T) {
	t.Helper()
	eventually(t, "the inbox to be marked", func() bool {
		_, marked, errorValue := scene.service.readMailNotifyMark(context.Background(), watchedMailUser)
		return errorValue == nil && marked
	})
}

func TestANewMessageInAWatchedInboxIsAnnouncedWithoutWaitingForThePoll(t *testing.T) {
	scene := startAnnouncingMailWatchScene(t)
	scene.watch(t)
	scene.waitForTheFirstMark(t)

	scene.server.deliver(t, "INBOX")

	heard := scene.plane.nextNotification(t)
	if heard.Tag != "mail-1" || len(heard.Emails) != 1 || heard.Emails[0] != watchedMailUser {
		t.Fatalf("the plane heard %+v", heard)
	}
	scene.plane.expectNoNotification(t, 4*quickMailWatchTiming.quietPeriod)
}

func TestMailThatArrivedWhileUnwatchedIsAnnouncedWhenWatchingBegins(t *testing.T) {
	scene := startAnnouncingMailWatchScene(t)
	if errorValue := scene.service.writeMailNotifyMark(context.Background(), watchedMailUser, 0); errorValue != nil {
		t.Fatal(errorValue)
	}
	scene.server.deliver(t, "INBOX")

	scene.watch(t)

	if heard := scene.plane.nextNotification(t); heard.Tag != "mail-1" {
		t.Fatalf("the plane heard %+v", heard)
	}
	scene.plane.expectNoNotification(t, 4*quickMailWatchTiming.quietPeriod)
}

func TestAMessageThePollAndTheWatcherBothSeeIsAnnouncedOnce(t *testing.T) {
	scene := startAnnouncingMailWatchScene(t)
	scene.plane.notifyDelay = 300 * time.Millisecond
	ctx := context.Background()
	wanted, errorValue := scene.service.mailAccountsToWatch(ctx)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	if errorValue := scene.service.writeMailNotifyMark(ctx, watchedMailUser, 0); errorValue != nil {
		t.Fatal(errorValue)
	}
	scene.server.deliver(t, "INBOX")

	var both sync.WaitGroup
	both.Go(func() { scene.service.announceUnwatchedMail(ctx) })
	both.Go(func() { scene.service.announceWatchedMail(ctx, wanted[watchedMailUser].account) })
	both.Wait()

	scene.plane.nextNotification(t)
	scene.plane.expectNoNotification(t, 4*quickMailWatchTiming.quietPeriod)
}

func TestTheWatchedInboxIsLeftToTheWatcherAndTheRestToThePoll(t *testing.T) {
	scene := startAnnouncingMailWatchScene(t)
	ctx := context.Background()
	if errorValue := scene.service.writeMailNotifyMark(ctx, watchedMailUser, 0); errorValue != nil {
		t.Fatal(errorValue)
	}
	scene.service.mailInboxes.of(watchedMailUser).watchers.Add(1)
	scene.server.deliver(t, "INBOX")

	scene.service.announceUnwatchedMail(ctx)
	scene.plane.expectNoNotification(t, 4*quickMailWatchTiming.quietPeriod)

	scene.service.mailInboxes.of(watchedMailUser).watchers.Add(-1)
	scene.service.announceUnwatchedMail(ctx)
	scene.plane.nextNotification(t)
}
