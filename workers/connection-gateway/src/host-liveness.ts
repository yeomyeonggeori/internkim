import { hostPingEveryMilliseconds } from './host-protocol';

export const hostSilenceLapseMilliseconds = hostPingEveryMilliseconds * 2 + 5_000;

export function hasHostGoneSilent(lastHeardAt: number, now: number): boolean {
	return now - lastHeardAt > hostSilenceLapseMilliseconds;
}
