const state = $state({ isAnnounced: false });

export const appUpdateReady = {
	get isAnnounced(): boolean {
		return state.isAnnounced;
	},
	announce(): void {
		state.isAnnounced = true;
	},
	dismiss(): void {
		state.isAnnounced = false;
	}
};
