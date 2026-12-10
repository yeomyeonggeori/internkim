package box

import "context"

func (daemon Daemon) keepTheDatabaseLive(ctx context.Context, session Session, keyring Keyring) {
	if daemon.KeepTheDatabaseLive != nil {
		daemon.KeepTheDatabaseLive(ctx, session, keyring)
	}
}

func (daemon Daemon) stopKeepingItLive() {
	if daemon.StopKeepingItLive != nil {
		daemon.StopKeepingItLive()
	}
}

func (daemon Daemon) forgetTheLiveDatabase() error {
	if daemon.ForgetTheLiveDatabase == nil {
		return nil
	}
	return daemon.ForgetTheLiveDatabase()
}
