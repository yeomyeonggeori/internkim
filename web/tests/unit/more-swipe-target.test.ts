import { describe, expect, test } from 'bun:test';
import { moreSwipeTargetOf, type MoreSwipeContext } from '../../src/lib/components/more-navigation';

const moreItemHrefs = ['/attendance/', '/mail/', '/organization/', '/crm/', '/data-room/', '/memory/', '/files/', '/runs/', '/settings/'];

function contextOf(overrides: Partial<MoreSwipeContext> = {}): MoreSwipeContext {
	return {
		isMobile: true,
		isBackSwipeHandledByPage: false,
		hasInPageBackAction: false,
		hasPageState: false,
		pathname: '/settings/',
		moreHref: '/more/',
		moreItemHrefs,
		...overrides
	};
}

describe('more swipe target', () => {
	test('disables swipe on desktop, primary tabs, more page itself, or page-handled swipes', () => {
		expect(moreSwipeTargetOf(contextOf({ isMobile: false }))).toEqual({ kind: 'none' });
		expect(moreSwipeTargetOf(contextOf({ isBackSwipeHandledByPage: true }))).toEqual({ kind: 'none' });
		for (const path of ['/assistant/', '/messenger/', '/task/', '/calendar/', '/more/']) {
			expect(moreSwipeTargetOf(contextOf({ pathname: path }))).toEqual({ kind: 'none' });
		}
	});

	test('returns to /more from any 1-step screen entered from more', () => {
		for (const path of moreItemHrefs) {
			expect(moreSwipeTargetOf(contextOf({ pathname: path }))).toEqual({ kind: 'more', href: '/more/' });
		}
	});

	test('runs an in-page back action before leaving the screen', () => {
		expect(moreSwipeTargetOf(contextOf({ pathname: '/mail/', hasInPageBackAction: true }))).toEqual({
			kind: 'in-page-back'
		});
	});

	test('returns to the previous page on nested routes under more', () => {
		expect(moreSwipeTargetOf(contextOf({ pathname: '/settings/notifications' }))).toEqual({
			kind: 'previous-page',
			fallbackHref: '/settings/'
		});
		expect(moreSwipeTargetOf(contextOf({ pathname: '/runs/run-123' }))).toEqual({
			kind: 'previous-page',
			fallbackHref: '/runs/'
		});
		expect(moreSwipeTargetOf(contextOf({ pathname: '/memory/schedules' }))).toEqual({
			kind: 'previous-page',
			fallbackHref: '/memory/'
		});
	});

	test('returns to the previous page when history state is pushed on a 1-step more route', () => {
		expect(moreSwipeTargetOf(contextOf({ pathname: '/crm/', hasPageState: true }))).toEqual({
			kind: 'previous-page',
			fallbackHref: '/more/'
		});
	});
});
