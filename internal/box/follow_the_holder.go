package box

import "context"

func (daemon Daemon) followTheHolder(ctx context.Context, session Session, keyring Keyring) {
	if daemon.FollowTheHolder != nil {
		daemon.FollowTheHolder(ctx, session, keyring)
	}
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
