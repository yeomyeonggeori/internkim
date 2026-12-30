import { describe, expect, test } from 'bun:test';
import { recordChangedEventKind } from '../../../src/lib/company-event';
import { isAnOrganizationChange } from '../../../src/lib/organization/organization-live-refresh';

describe('organization live refresh matching', () => {
	test('matches record.changed events carrying organization', () => {
		expect(isAnOrganizationChange({ kind: recordChangedEventKind, subjects: ['organization'] })).toBe(true);
		expect(isAnOrganizationChange({ kind: recordChangedEventKind, subjects: ['task', 'organization'] })).toBe(true);
	});

	test('ignores unrelated record changes and other event kinds', () => {
		expect(isAnOrganizationChange({ kind: recordChangedEventKind, subjects: ['task'] })).toBe(false);
		expect(isAnOrganizationChange({ kind: recordChangedEventKind, subjects: ['attendance'] })).toBe(false);
		expect(isAnOrganizationChange({ kind: recordChangedEventKind })).toBe(false);
		expect(isAnOrganizationChange({ kind: 'message.arrived', subjects: ['organization'] })).toBe(false);
	});
});
