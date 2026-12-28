import { describe, expect, test } from 'bun:test';
import { recordChangedEventKind } from '../../../src/lib/company-event';
import { isAnAttendanceChange } from '../../../src/lib/attendance/attendance-live-refresh';

describe('attendance live refresh matching', () => {
	test('matches record.changed events carrying attendance', () => {
		expect(isAnAttendanceChange({ kind: recordChangedEventKind, subjects: ['attendance'] })).toBe(true);
		expect(isAnAttendanceChange({ kind: recordChangedEventKind, subjects: ['task', 'attendance'] })).toBe(true);
	});

	test('ignores unrelated record changes and other event kinds', () => {
		expect(isAnAttendanceChange({ kind: recordChangedEventKind, subjects: ['task'] })).toBe(false);
		expect(isAnAttendanceChange({ kind: recordChangedEventKind })).toBe(false);
		expect(isAnAttendanceChange({ kind: 'message.arrived', subjects: ['attendance'] })).toBe(false);
	});
});
