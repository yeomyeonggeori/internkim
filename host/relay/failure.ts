export function reasonOf(failure: unknown): string {
	return failure instanceof Error ? failure.message : String(failure);
}

export const defaultBackoffJitterRatio = 0.25;

export function doublingDelayMilliseconds(
	failures: number,
	firstMilliseconds: number,
	longestMilliseconds: number,
	jitterRatio = defaultBackoffJitterRatio,
	random: () => number = Math.random
): number {
	const base = Math.min(firstMilliseconds * 2 ** Math.max(failures - 1, 0), longestMilliseconds);
	if (jitterRatio <= 0) return base;
	const factor = 1 - jitterRatio + jitterRatio * random();
	return Math.max(1, Math.min(longestMilliseconds, Math.round(base * factor)));
}
