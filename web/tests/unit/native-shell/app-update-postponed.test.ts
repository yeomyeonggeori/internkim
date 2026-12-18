import { describe, expect, test } from 'bun:test';
import type { AvailableAppUpdate } from '../../../src/lib/native-shell/app-update';
import { offeredAppUpdateOf } from '../../../src/lib/native-shell/app-update-postponed';

function updateTo(version: string): AvailableAppUpdate {
	return { version, install: async () => {} };
}

describe('the update the rail offers once the person said later', () => {
	test('offers what is available while nothing was postponed', () => {
		expect(offeredAppUpdateOf(updateTo('1.2.0'), null)?.version).toBe('1.2.0');
	});

	test('offers nothing when nothing is available', () => {
		expect(offeredAppUpdateOf(null, null)).toBeNull();
		expect(offeredAppUpdateOf(null, '1.2.0')).toBeNull();
	});

	test('hides the version the person postponed, even when a later check finds it again', () => {
		expect(offeredAppUpdateOf(updateTo('1.2.0'), '1.2.0')).toBeNull();
	});

	test('offers a version other than the postponed one', () => {
		expect(offeredAppUpdateOf(updateTo('1.3.0'), '1.2.0')?.version).toBe('1.3.0');
	});
});
