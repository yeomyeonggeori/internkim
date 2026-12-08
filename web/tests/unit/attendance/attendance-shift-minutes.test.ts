import { describe, expect, test } from 'bun:test';
import type { AttendanceEvent } from '../../../src/routes/attendance/attendance-context.svelte';
import { computeDayEvents, minutesWorkedSinceFirstShiftBegan } from '../../../src/routes/attendance/shared/attendance-day-events';

const today = '2026-12-08';
const yesterday = '2026-12-07';
const now = new Date('2026-12-08T06:40:00.000Z');

describe('minutes worked since the first shift began', () => {
	test('counts a shift that crossed midnight whole, then the shift running now', () => {
		const events = [
			attendanceEvent('home-in', 'clock_in', '2026-12-07T13:00:00.000Z', yesterday, '22:00:00', '재택'),
			attendanceEvent('home-out', 'clock_out', '2026-12-07T17:00:00.000Z', today, '02:00:00'),
			attendanceEvent('office-in', 'clock_in', '2026-12-07T23:00:00.000Z', today, '08:00:00', '사무실'),
		];

		const day = computeDayEvents(today, events, { currentDate: today, now });

		expect(minutesWorkedSinceFirstShiftBegan(day, now)).toBe(4 * 60 + 7 * 60 + 40);
	});

	test('counts a shift still open since yesterday once', () => {
		const events = [attendanceEvent('night-in', 'clock_in', '2026-12-07T13:00:00.000Z', yesterday, '22:00:00', '재택')];

		const day = computeDayEvents(today, events, { currentDate: today, now });

		expect(minutesWorkedSinceFirstShiftBegan(day, now)).toBe(17 * 60 + 40);
	});

	test('leaves out a shift that ended before midnight', () => {
		const events = [
			attendanceEvent('evening-in', 'clock_in', '2026-12-07T10:00:00.000Z', yesterday, '19:00:00', '재택'),
			attendanceEvent('evening-out', 'clock_out', '2026-12-07T13:00:00.000Z', yesterday, '22:00:00'),
			attendanceEvent('office-in', 'clock_in', '2026-12-08T00:00:00.000Z', today, '09:00:00', '사무실'),
			attendanceEvent('office-out', 'clock_out', '2026-12-08T03:00:00.000Z', today, '12:00:00'),
		];

		const day = computeDayEvents(today, events, { currentDate: today, now });

		expect(minutesWorkedSinceFirstShiftBegan(day, now)).toBe(3 * 60);
	});
});

function attendanceEvent(
	id: string,
	kind: AttendanceEvent['kind'],
	occurredAt: string,
	localDate: string,
	localTime: string,
	locationName = ''
): AttendanceEvent {
	return {
		id,
		email: 'user@example.com',
		displayName: 'User',
		kind,
		occurredAt,
		localDate,
		localTime,
		timeZoneAtEvent: 'Asia/Seoul',
		source: 'test',
		resultPostID: `${id}-post`,
		locationID: locationName,
		locationName,
	};
}
