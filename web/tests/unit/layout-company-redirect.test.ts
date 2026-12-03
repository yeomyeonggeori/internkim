import { describe, expect, test } from 'bun:test';
import { _companyRedirectTarget } from '../../src/routes/+layout';

describe('root layout company slug redirect', () => {
	test('prefixes unprefixed company routes with the signed-in member slug', () => {
		expect(_companyRedirectTarget('/attendance/', '?date=2026-04-01', 'alpha')).toBe('/alpha/attendance/?date=2026-04-01');
		expect(_companyRedirectTarget('/messenger', '', 'alpha')).toBe('/alpha/messenger');
	});

	test('redirects stale or mismatched company slugs to the member company slug', () => {
		expect(_companyRedirectTarget('/beta/attendance/', '?tab=team', 'alpha')).toBe('/alpha/attendance/?tab=team');
		expect(_companyRedirectTarget('/beta', '?from=push', 'alpha')).toBe('/alpha?from=push');
	});

	test('does not redirect when already on the member company slug', () => {
		expect(_companyRedirectTarget('/alpha/attendance/', '?tab=team', 'alpha')).toBeNull();
		expect(_companyRedirectTarget('/alpha', '', 'alpha')).toBeNull();
	});

	test('does not redirect open, shared, auth, or onboarding paths', () => {
		expect(_companyRedirectTarget('/beta/room', '?doc=1', 'alpha')).toBeNull();
		expect(_companyRedirectTarget('/share/company-123', '', 'alpha')).toBeNull();
		expect(_companyRedirectTarget('/start', '?next=%2Ftask', 'alpha')).toBeNull();
		expect(_companyRedirectTarget('/auth/claim', '', 'alpha')).toBeNull();
		expect(_companyRedirectTarget('/oauth/consent', '?client_id=1', 'alpha')).toBeNull();
		expect(_companyRedirectTarget('/', '', 'alpha')).toBeNull();
	});

	test('does not redirect when member has no company slug', () => {
		expect(_companyRedirectTarget('/beta/attendance/', '', '')).toBeNull();
		expect(_companyRedirectTarget('/attendance/', '', '')).toBeNull();
	});
});
