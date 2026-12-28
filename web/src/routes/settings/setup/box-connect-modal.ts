export type ConnectModalStep = 'guide' | 'searching' | 'found' | 'not-found';
export type ConnectNetworkTab = 'wifi' | 'wired';

export const CONNECT_SEARCH_TIMEOUT_MS = 15_000;
export const CONNECT_POLL_INTERVAL_MS = 2_500;
export const SETUP_WIFI_PASSWORD = 'intern-kim';
export const SETUP_WIFI_PREFIX = 'kimmini-…';

export function resolveConnectModalStep(input: {
	currentStep: ConnectModalStep;
	waitingCount: number;
	hasVerified: boolean;
	searchTimedOut: boolean;
}): ConnectModalStep {
	if (input.hasVerified) return 'found';
	if (input.currentStep === 'searching') {
		if (input.waitingCount > 0) return 'found';
		if (input.searchTimedOut) return 'not-found';
		return 'searching';
	}
	return input.currentStep;
}
