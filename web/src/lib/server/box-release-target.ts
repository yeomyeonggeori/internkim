import { isOlderRelease } from '$lib/host/host-version-order';

export function targetAStandbyTakes(target: string | null, running: string | null): string | null {
	if (target === null) return null;
	if (running !== null && isOlderRelease(target, running)) return null;
	return target;
}

export function standbyBoxesShortOf<Short extends { packageVersion: string | null }>(target: string, standing: Short[]): Short[] {
	return standing.filter((short) => short.packageVersion === null || !isOlderRelease(target, short.packageVersion));
}
