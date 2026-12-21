type AppUpdateReadyState = { announcedVersion: string | null; postponedVersion: string | null };

const state = $state<AppUpdateReadyState>({ announcedVersion: null, postponedVersion: null });

export const appUpdateReady = {
	get isAnnounced(): boolean {
		return state.announcedVersion !== null;
	},
	get postponedVersion(): string | null {
		return state.postponedVersion;
	},
	announce(version: string): void {
		state.announcedVersion = version;
	},
	postpone(): void {
		if (state.announcedVersion === null) return;
		state.postponedVersion = state.announcedVersion;
		state.announcedVersion = null;
	},
	holdUntilRelaunch(version: string): void {
		state.announcedVersion = null;
		state.postponedVersion = version;
	},
	dismiss(): void {
		state.announcedVersion = null;
	}
};
