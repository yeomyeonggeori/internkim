export type ComputerSeen = {
	isRunning: boolean;
	runningImage: string;
	releasedImage: string;
	recentStarts: number[];
	now: number;
};

export type UpkeepStep = 'wait' | 'start' | 'replace';

const updateHourUTC = 19;
const startsBeforeSlowingDown = 5;
const slowedStartMilliseconds = 10 * 60_000;
export const recentStartMilliseconds = 60 * 60_000;

export function nextStep(seen: ComputerSeen): UpkeepStep {
	if (!seen.isRunning) return isFailingToStay(seen) ? 'wait' : 'start';
	if (!seen.runningImage || seen.runningImage === seen.releasedImage) return 'wait';
	return new Date(seen.now).getUTCHours() === updateHourUTC ? 'replace' : 'wait';
}

export function startsStillRecent(starts: number[], now: number): number[] {
	return starts.filter((startedAt) => now - startedAt < recentStartMilliseconds);
}

function isFailingToStay({ recentStarts, now }: ComputerSeen): boolean {
	const recent = startsStillRecent(recentStarts, now);
	if (recent.length < startsBeforeSlowingDown) return false;
	return now - Math.max(...recent) < slowedStartMilliseconds;
}
