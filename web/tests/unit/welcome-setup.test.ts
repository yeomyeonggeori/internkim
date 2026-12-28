import { describe, expect, test } from 'bun:test';
import { resolveWelcomeSetup } from '../../src/lib/onboarding/welcome-setup';

describe('resolveWelcomeSetup', () => {
	test('admin with no box and unfunded on desktop sees needMini and all three actions', () => {
		expect(
			resolveWelcomeSetup({ isAdmin: true, hasBox: false, isFunded: false, isPhoneApp: false })
		).toEqual({
			isReady: false,
			headingKey: 'needMini',
			actions: [
				{ key: 'connect', path: '/settings/host?connect=1' },
				{ key: 'billing', path: '/settings/billing' },
				{ key: 'invite', path: '/organization?invite=1' }
			]
		});
	});

	test('admin with no box on phone app omits billing action', () => {
		expect(
			resolveWelcomeSetup({ isAdmin: true, hasBox: false, isFunded: false, isPhoneApp: true })
		).toEqual({
			isReady: false,
			headingKey: 'needMini',
			actions: [
				{ key: 'connect', path: '/settings/host?connect=1' },
				{ key: 'invite', path: '/organization?invite=1' }
			]
		});
	});

	test('admin with box and unfunded on desktop sees needFund with billing and invite', () => {
		expect(
			resolveWelcomeSetup({ isAdmin: true, hasBox: true, isFunded: false, isPhoneApp: false })
		).toEqual({
			isReady: false,
			headingKey: 'needFund',
			actions: [
				{ key: 'billing', path: '/settings/billing' },
				{ key: 'invite', path: '/organization?invite=1' }
			]
		});
	});

	test('admin with box and funded is ready with no actions including invite', () => {
		expect(
			resolveWelcomeSetup({ isAdmin: true, hasBox: true, isFunded: true, isPhoneApp: false })
		).toEqual({
			isReady: true,
			headingKey: 'ready',
			actions: []
		});
	});

	test('admin with box on phone app is ready with no actions', () => {
		expect(
			resolveWelcomeSetup({ isAdmin: true, hasBox: true, isFunded: false, isPhoneApp: true })
		).toEqual({
			isReady: true,
			headingKey: 'ready',
			actions: []
		});
	});

	test('non-admin member with no box sees waitingForAdmin and no actions', () => {
		expect(
			resolveWelcomeSetup({ isAdmin: false, hasBox: false, isFunded: false, isPhoneApp: false })
		).toEqual({
			isReady: false,
			headingKey: 'waitingForAdmin',
			actions: []
		});
	});
});
