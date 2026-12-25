import { describe, expect, test } from 'bun:test';
import type { BoxCodeReading } from '../../../src/lib/native-shell/box-code';
import { readCodeUntilItAnswers, readingMilliseconds } from '../../../src/routes/settings/setup/read-code-until';

function readingsInTurn(readings: BoxCodeReading[]) {
	let elapsed = 0;
	let asked = 0;
	const last = readings.at(-1);
	if (!last) throw new Error('a test names at least one reading');
	const clock = {
		now: () => elapsed,
		pause: async (milliseconds: number) => {
			elapsed += milliseconds;
		}
	};
	const read = async () => readings[asked++] ?? last;
	return { read, clock, askedTimes: () => asked, elapsed: () => elapsed };
}

describe('reading the code a box shows', () => {
	test('asks again while the person answers the network permission or the box draws a code', async () => {
		const box = readingsInTurn([{ failure: 'unreachable' }, { failure: 'noCodeNow' }, { code: 'ABCD-EFGH' }]);
		expect(await readCodeUntilItAnswers(box.read, box.clock)).toBe('ABCD-EFGH');
		expect(box.askedTimes()).toBe(3);
	});

	test('stops asking a box that never answers', async () => {
		const box = readingsInTurn([{ failure: 'unreachable' }]);
		expect(await readCodeUntilItAnswers(box.read, box.clock)).toBeNull();
		expect(box.elapsed()).toBeLessThan(readingMilliseconds);
	});

	test('asks once when asking again cannot help', async () => {
		const failures = ['tooOldToAnswer', 'anotherBox', 'networkRefused'] as const;
		for (const failure of failures) {
			const box = readingsInTurn([{ failure }]);
			expect(await readCodeUntilItAnswers(box.read, box.clock)).toBeNull();
			expect(box.askedTimes()).toBe(1);
		}
	});
});
