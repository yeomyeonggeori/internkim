import { isOlderRelease } from '$lib/host/host-version-order';

export function targetAFollowerTakes(target: string | null, running: string | null): string | null {
	if (target === null) return null;
	if (running !== null && isOlderRelease(target, running)) return null;
	return target;
}

export function otherBoxesShortOf<Short extends { packageVersion: string | null }>(target: string, others: Short[]): Short[] {
	return others.filter((short) => short.packageVersion === null || !isOlderRelease(target, short.packageVersion));
}
