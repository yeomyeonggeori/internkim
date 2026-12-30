import { describe, expect, test } from 'bun:test';
import { moreBackTargetOf, type MoreBackContext } from '../../src/lib/components/more-navigation';

const moreItemHrefs = ['/attendance/', '/mail/', '/organization/', '/crm/', '/data-room/', '/memory/', '/files/', '/runs/', '/settings/'];

function contextOf(overrides: Partial<MoreBackContext> = {}): MoreBackContext {
	return { hasInPageBack: false, pathname: '/settings/', moreHref: '/more/', moreItemHrefs, ...overrides };
}

describe('the step back below the more page', () => {
	test('is none on the primary tabs and the more page itself', () => {
		for (const pathname of ['/assistant/', '/messenger/', '/task/', '/calendar/', '/more/']) {
			expect(moreBackTargetOf(contextOf({ pathname, hasInPageBack: true }))).toBeUndefined();
		}
	});

	test('is the more page from any screen it lists', () => {
		for (const pathname of moreItemHrefs) {
			expect(moreBackTargetOf(contextOf({ pathname }))).toEqual({ kind: 'more', href: '/more/' });
		}
	});

	test('is what the page opened last before the screen is left', () => {
		for (const pathname of ['/mail/', '/runs/run-123']) {
			expect(moreBackTargetOf(contextOf({ pathname, hasInPageBack: true }))).toEqual({ kind: 'in-page' });
		}
	});

	test('is the screen above from a nested route', () => {
		expect(moreBackTargetOf(contextOf({ pathname: '/settings/notifications' }))).toEqual({ kind: 'previous-page', href: '/settings/' });
		expect(moreBackTargetOf(contextOf({ pathname: '/runs/run-123' }))).toEqual({ kind: 'previous-page', href: '/runs/' });
		expect(moreBackTargetOf(contextOf({ pathname: '/memory/schedules' }))).toEqual({ kind: 'previous-page', href: '/memory/' });
	});
});
