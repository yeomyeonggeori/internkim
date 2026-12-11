package box

import (
	"context"
	"time"
)

func (daemon Daemon) followTheHolder(ctx context.Context, session Session, keyring Keyring, identity Identity) {
	if daemon.FollowTheHolder == nil {
		return
	}
	daemon.FollowTheHolder(ctx, Following{
		Session: session,
		Keyring: keyring,
		ReportFollowed: func(reporting context.Context, followedThrough time.Time) error {
			return daemon.Client.ReportFollowed(reporting, identity, followedThrough)
		},
	})
}

func (daemon Daemon) stopFollowingTheHolder() {
	if daemon.StopFollowingTheHolder != nil {
		daemon.StopFollowingTheHolder()
	}
}

func (daemon Daemon) forgetWhatItFollowed() error {
	if daemon.ForgetWhatItFollowed == nil {
		return nil
	}
	return daemon.ForgetWhatItFollowed()
}

func (daemon Daemon) letGoOfWhatItFollowed() error {
	if daemon.LetGoOfWhatItFollowed == nil {
		return nil
	}
	return daemon.LetGoOfWhatItFollowed()
}
