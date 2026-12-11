package box

import (
	"context"
	"log"
)

func (daemon Daemon) leaseAcknowledgment() *int64 {
	if daemon.Heartbeat == nil {
		return nil
	}
	return daemon.Heartbeat.Acknowledgment()
}

func (daemon Daemon) holdTheLease(ctx context.Context, session Session) {
	if daemon.Heartbeat == nil {
		return
	}
	daemon.Heartbeat.Hold(ctx, session, StandingHooks{StandDown: daemon.standDownForTheLease, StandUp: daemon.standUpForTheLease})
}

func (daemon Daemon) releaseTheLease() {
	if daemon.Heartbeat != nil {
		daemon.Heartbeat.Release()
	}
}

func (daemon Daemon) standDownForTheLease() error {
	daemon.forgetTheQueueAddress()
	if daemon.StopServices == nil {
		return nil
	}
	return daemon.StopServices()
}

func (daemon Daemon) standUpForTheLease() error {
	if daemon.installedCompany() == "" {
		log.Printf("this box stopped before it finished taking the company over, so it takes it over again instead of starting its services")
		return nil
	}
	if daemon.StandUp == nil {
		return nil
	}
	log.Printf("this box starts the services it stopped")
	return daemon.StandUp()
}

func (daemon Daemon) watchTheHolder(ctx context.Context, identity Identity) {
	if daemon.HolderWatch == nil {
		return
	}
	ask := func(asking context.Context) (LeaseClaim, error) {
		return daemon.Client.TakeTheCompany(asking, identity)
	}
	daemon.HolderWatch.start(ctx, ask, daemon.wake)
}

func (daemon Daemon) endTheHolderWatch() {
	if daemon.HolderWatch != nil {
		daemon.HolderWatch.end()
	}
}

func (daemon Daemon) wake() {
	if daemon.Woken == nil {
		return
	}
	select {
	case daemon.Woken <- struct{}{}:
	default:
	}
}
