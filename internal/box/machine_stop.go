package box

import (
	"context"
	"log"
	"time"
)

const (
	ReleasingTakesAtMost = 9 * time.Minute
	logCatchUpCheckEvery = time.Second
)

func (daemon Daemon) releaseTheCompanyIfTheMachineStops(identity Identity) {
	epoch := daemon.heldEpoch()
	if epoch == 0 || daemon.MachineIsStopping == nil || !daemon.MachineIsStopping() {
		return
	}
	releasing, stop := context.WithTimeout(context.Background(), ReleasingTakesAtMost)
	defer stop()
	daemon.keepABaseBackup(releasing)
	if errorValue := daemon.waitForTheLogToKeepUp(releasing); errorValue != nil {
		log.Printf("this machine is stopping, but the store has not kept everything the company database wrote, so this box leaves the company held and a follower waits for the lease to lapse: %v", errorValue)
		return
	}
	daemon.releaseTheLease()
	isReleased, errorValue := daemon.Client.ReleaseTheCompany(releasing, identity, epoch)
	if errorValue != nil {
		log.Printf("this machine is stopping, and releasing the company failed, so a follower waits for the lease to lapse: %v", errorValue)
		return
	}
	if !isReleased {
		log.Printf("this machine is stopping, and the company had already moved on from epoch %d, so there was nothing to release", epoch)
		return
	}
	log.Printf("this machine is stopping, so this box released the company it held under epoch %d", epoch)
}

func (daemon Daemon) heldEpoch() int64 {
	if daemon.Heartbeat == nil {
		return 0
	}
	return daemon.Heartbeat.HeldEpoch()
}

func (daemon Daemon) keepABaseBackup(ctx context.Context) {
	if daemon.KeepABaseBackup == nil {
		return
	}
	if errorValue := daemon.KeepABaseBackup(ctx); errorValue != nil {
		log.Printf("this machine is stopping, and keeping a base backup failed, so the next take-over replays the log from the last one: %v", errorValue)
	}
}

func (daemon Daemon) waitForTheLogToKeepUp(ctx context.Context) error {
	var lastAnswer error
	for range int(ReleasingTakesAtMost / logCatchUpCheckEvery) {
		lastAnswer = daemon.Heartbeat.LogKeepsUp(ctx)
		if lastAnswer == nil {
			return nil
		}
		if errorValue := daemon.sleep(ctx, logCatchUpCheckEvery); errorValue != nil {
			return lastAnswer
		}
	}
	return lastAnswer
}
