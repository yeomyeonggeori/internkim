import type { BoxCodeFailure } from '$lib/native-shell/box-code-failure';
import type { BoxCodeReading } from '$lib/native-shell/box-code';

export const readingMilliseconds = 20_000;
const pauseMilliseconds = 1500;
const failuresThatMayPass: BoxCodeFailure[] = ['unreachable', 'noCodeNow'];

type Clock = { now: () => number; pause: (milliseconds: number) => Promise<void> };

const wallClock: Clock = {
	now: () => Date.now(),
	pause: (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds))
};

export async function readCodeUntilItAnswers(read: () => Promise<BoxCodeReading>, clock: Clock = wallClock): Promise<string | null> {
	const deadline = clock.now() + readingMilliseconds;
	while (true) {
		const reading = await read();
		if ('code' in reading) return reading.code;
		if (!failuresThatMayPass.includes(reading.failure) || clock.now() + pauseMilliseconds >= deadline) return null;
		await clock.pause(pauseMilliseconds);
	}
}
