import { describe, expect, test } from 'bun:test';
import { isStaleOpenClockIn } from '../../../supabase/functions/_shared/announce-attendance.ts';
import { liveActivityPayload } from '../../../supabase/functions/_shared/apns-live-activity.ts';
import { activityChangesFor, activityEndsWithNothingOnRecord } from '../../../supabase/functions/_shared/attendance-live-activity.ts';
import {
	widgetClockOf,
	widgetDeviceKinds,
	widgetRefreshPayload
} from '../../../supabase/functions/_shared/attendance-widget-refresh.ts';
import { fcmWidgetRefreshMessage } from '../../../supabase/functions/_shared/fcm.ts';
import { noPushKeys } from '../../../supabase/functions/_shared/push-keys.ts';

const alert = { title: '출근', body: '사무실 · 09:02' };
const starter = { kind: 'apns-activity-start', address: 'start-token' };
const running = { kind: 'apns-activity', address: 'activity-token' };

describe('the Live Activity a clock leaves on its own phones', () => {
	test('a clock-in starts one on every phone that can start one', () => {
		const changes = activityChangesFor(
			{ kind: 'clock_in', location: '사무실', occurred_at: '2026-09-17T00:02:00Z' },
			[starter],
			alert,
			0
		);
		expect(changes).toEqual([
			{
				device: starter,
				change: { event: 'start', state: { startedAt: 1789603320, earlierMinutes: 0, location: '사무실' }, alert }
			}
		]);
	});

	test('a second shift starts the count at what the day already holds, not at zero', () => {
		const [{ change }] = activityChangesFor(
			{ kind: 'clock_in', location: '사무실', occurred_at: '2026-09-17T05:02:00Z' },
			[starter],
			alert,
			300
		);
		expect(change.state).toEqual({ startedAt: 1789621320, earlierMinutes: 300, location: '사무실' });
	});

	test('a clock-in while one is known to run ends it before starting a fresh one, since the person may have cleared it', () => {
		const changes = activityChangesFor(
			{ kind: 'clock_in', location: '재택', occurred_at: '2026-09-17T04:00:00Z' },
			[starter, running],
			alert,
			0
		);
		expect(changes.map(({ device, change }) => [device.address, change.event])).toEqual([
			['activity-token', 'end'],
			['start-token', 'start']
		]);
	});

	test('a clock-out ends the running one and never starts anything', () => {
		const changes = activityChangesFor(
			{ kind: 'clock_out', location: null, occurred_at: '2026-09-17T09:00:00Z' },
			[starter, running],
			alert,
			0
		);
		expect(changes.map(({ device, change }) => [device.address, change.event])).toEqual([['activity-token', 'end']]);
	});

	test('a clock-out with nothing running asks nothing of any phone', () => {
		expect(
			activityChangesFor({ kind: 'clock_out', location: null, occurred_at: '2026-09-17T09:00:00Z' }, [starter], alert, 0)
		).toEqual([]);
	});

	test('a silent refresh updates only an already running Live Activity and never starts one with an alert', () => {
		const changes = activityChangesFor(
			{ kind: 'clock_in', location: '재택', occurred_at: '2026-09-17T04:00:00Z' },
			[starter, running],
			alert,
			60,
			false
		);
		expect(changes).toEqual([
			{
				device: running,
				change: { event: 'update', state: { startedAt: 1789617600, earlierMinutes: 60, location: '재택' } }
			}
		]);
		expect(
			activityChangesFor(
				{ kind: 'clock_in', location: '재택', occurred_at: '2026-09-17T04:00:00Z' },
				[starter],
				alert,
				60,
				false
			)
		).toEqual([]);
	});
});

describe('the Live Activity once the only clock was taken back', () => {
	test('ends the running one and never starts anything', () => {
		expect(activityEndsWithNothingOnRecord([starter, running], 1789603330)).toEqual([
			{ device: running, change: { event: 'end', state: { startedAt: 1789603330, earlierMinutes: 0, location: '' } } }
		]);
	});

	test('asks nothing of a phone with none running', () => {
		expect(activityEndsWithNothingOnRecord([starter], 1789603330)).toEqual([]);
	});

	test('treats a clock-in older than 24 hours as stale rather than an active shift', () => {
		const now = Math.floor(Date.parse('2026-09-18T01:00:00Z') / 1000);
		expect(isStaleOpenClockIn({ id: 'old', kind: 'clock_in', location: '사무실', occurred_at: '2026-09-17T00:00:00Z' }, now)).toBe(true);
		expect(isStaleOpenClockIn({ id: 'recent', kind: 'clock_in', location: '사무실', occurred_at: '2026-09-17T02:00:00Z' }, now)).toBe(false);
		expect(isStaleOpenClockIn({ id: 'out', kind: 'clock_out', location: null, occurred_at: '2026-09-17T00:00:00Z' }, now)).toBe(false);
	});
});

describe('the Live Activity payload', () => {
	const state = { startedAt: 1789603320, earlierMinutes: 0, location: '사무실' };

	test('a start names the attributes the app declared and says why it appeared', () => {
		expect(liveActivityPayload({ event: 'start', state, alert }, 1789603330)).toEqual({
			aps: {
				timestamp: 1789603330,
				event: 'start',
				'content-state': state,
				'attributes-type': 'AttendanceActivityAttributes',
				attributes: {},
				alert
			}
		});
	});

	test('an update carries only the content state with no alert', () => {
		expect(liveActivityPayload({ event: 'update', state }, 1789603330)).toEqual({
			aps: { timestamp: 1789603330, event: 'update', 'content-state': state }
		});
	});

	test('an end dismisses at once', () => {
		expect(liveActivityPayload({ event: 'end', state }, 1789603330)).toEqual({
			aps: { timestamp: 1789603330, event: 'end', 'content-state': state, 'dismissal-date': 1789603330 }
		});
	});
});

describe("the push that refreshes a member's own widgets", () => {
	test('carries the newest clock, and a clock-out once nothing is on record', () => {
		expect(widgetClockOf({ kind: 'clock_in' })).toBe('clock_in');
		expect(widgetClockOf(null)).toBe('clock_out');
	});

	test('wakes the app without showing anything and says which clock it carries', () => {
		expect(widgetRefreshPayload('clock_out')).toEqual({
			aps: { 'content-available': 1 },
			widget: 'attendance',
			clock: 'clock_out'
		});
	});

	test('reaches an Android phone as data alone, so nothing is shown there either', () => {
		expect(fcmWidgetRefreshMessage('device-token-sample', 'clock_in')).toEqual({
			message: {
				token: 'device-token-sample',
				data: { widget: 'attendance', clock: 'clock_in' },
				android: { priority: 'NORMAL' }
			}
		});
	});

	test('goes to iPhones and Android phones only where the plane holds their key', () => {
		const apns = { keyID: 'k', teamID: 't', bundleID: 'b', privateKey: 'p', environment: 'sandbox' as const };
		const fcm = { projectID: 'p', clientEmail: 'c@example.com', privateKey: 'k' };
		expect(widgetDeviceKinds(noPushKeys)).toEqual([]);
		expect(widgetDeviceKinds({ ...noPushKeys, fcm })).toEqual(['fcm']);
		expect(widgetDeviceKinds({ ...noPushKeys, apns, fcm })).toEqual(['apns', 'fcm']);
	});
});
