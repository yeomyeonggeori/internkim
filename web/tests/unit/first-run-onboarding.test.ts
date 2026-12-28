import { describe, expect, test } from 'bun:test';
import { FORMS } from '../../src/lib/onboarding/buddy/forms';
import { within } from '../../src/lib/onboarding/buddy/limbs';
import {
	ALL_STEPS,
	AUTO_ADVANCE_SECONDS,
	ONBOARDING_COMPLETED_KEY,
	PUSH_ASKED_KEY,
	PUSH_ASKED_VALUE,
	STORY_STEPS,
	clearOnboardingCompleted,
	isOnboardingCompleted,
	isPreviewRequested,
	markOnboardingCompleted,
	markPushAsked,
	nextStepOf,
	previousStepOf,
	shouldShowFirstRunOnboarding
} from '../../src/lib/onboarding/first-run-state';
import { firstRunMessages, type TitleLine } from '../../src/lib/onboarding/first-run-text';

function createMemoryStorage() {
	const map = new Map<string, string>();
	return {
		getItem(key: string) {
			return map.get(key) ?? null;
		},
		setItem(key: string, value: string) {
			map.set(key, value);
		},
		removeItem(key: string) {
			map.delete(key);
		}
	};
}

function createThrowingStorage() {
	return {
		getItem() {
			throw new Error('storage disabled');
		},
		setItem() {
			throw new Error('storage disabled');
		},
		removeItem() {
			throw new Error('storage disabled');
		}
	};
}

function flattenTitle(lines: readonly TitleLine[]): string {
	return lines.map((line) => `${line.before}${line.emphasis ?? ''}${line.after}`).join(' ');
}

function emphasisCount(lines: readonly TitleLine[]): number {
	return lines.filter((line) => Boolean(line.emphasis)).length;
}

describe('first-run onboarding visibility and navigation', () => {
	test('shouldShowFirstRunOnboarding gates on browser, native app, embed, preview, sign-in, auth gate, and completion', () => {
		const base = {
			isBrowser: true,
			isNativeApp: true,
			isEmbedded: false,
			isSignedIn: false,
			usesAuthGate: true,
			isCompleted: false,
			forcePreview: false
		};

		expect(shouldShowFirstRunOnboarding(base)).toBe(true);
		expect(shouldShowFirstRunOnboarding({ ...base, isBrowser: false })).toBe(false);
		expect(shouldShowFirstRunOnboarding({ ...base, isNativeApp: false })).toBe(false);
		expect(shouldShowFirstRunOnboarding({ ...base, isEmbedded: true })).toBe(false);
		expect(shouldShowFirstRunOnboarding({ ...base, isSignedIn: true })).toBe(false);
		expect(shouldShowFirstRunOnboarding({ ...base, usesAuthGate: false })).toBe(false);
		expect(shouldShowFirstRunOnboarding({ ...base, isCompleted: true })).toBe(false);

		expect(
			shouldShowFirstRunOnboarding({
				...base,
				isNativeApp: false,
				isSignedIn: true,
				isCompleted: true,
				forcePreview: true
			})
		).toBe(true);
		expect(shouldShowFirstRunOnboarding({ ...base, isBrowser: false, forcePreview: true })).toBe(false);
		expect(shouldShowFirstRunOnboarding({ ...base, isEmbedded: true, forcePreview: true })).toBe(false);
	});

	test('AUTO_ADVANCE_SECONDS matches story timing rules', () => {
		expect(STORY_STEPS).toEqual(['hello', 'request', 'menu', 'memory', 'anywhere']);
		expect(AUTO_ADVANCE_SECONDS.hello).toBeUndefined();
		expect(AUTO_ADVANCE_SECONDS.request).toBe(8);
		expect(AUTO_ADVANCE_SECONDS.menu).toBe(5);
		expect(AUTO_ADVANCE_SECONDS.memory).toBe(5);
		expect(AUTO_ADVANCE_SECONDS.anywhere).toBeUndefined();
		expect(AUTO_ADVANCE_SECONDS.notify).toBeUndefined();
		expect(AUTO_ADVANCE_SECONDS.permission).toBeUndefined();
	});

	test('nextStepOf and previousStepOf walk all steps cleanly', () => {
		expect(ALL_STEPS).toEqual(['hello', 'request', 'menu', 'memory', 'anywhere', 'notify', 'permission']);
		expect(nextStepOf('hello')).toBe('request');
		expect(nextStepOf('request')).toBe('menu');
		expect(nextStepOf('menu')).toBe('memory');
		expect(nextStepOf('memory')).toBe('anywhere');
		expect(nextStepOf('anywhere')).toBe('notify');
		expect(nextStepOf('notify')).toBe('permission');
		expect(nextStepOf('permission')).toBe('done');

		expect(previousStepOf('hello')).toBeNull();
		expect(previousStepOf('request')).toBe('hello');
		expect(previousStepOf('notify')).toBe('anywhere');
		expect(previousStepOf('permission')).toBe('notify');
	});

	test('isPreviewRequested matches onboarding=1 query parameter', () => {
		expect(isPreviewRequested('?onboarding=1')).toBe(true);
		expect(isPreviewRequested('?foo=bar&onboarding=1')).toBe(true);
		expect(isPreviewRequested('?onboarding=0')).toBe(false);
		expect(isPreviewRequested('')).toBe(false);
	});

	test('storage helpers persist completion and push-asked flag safely', () => {
		const storage = createMemoryStorage();
		expect(isOnboardingCompleted(storage)).toBe(false);

		markOnboardingCompleted(storage);
		expect(storage.getItem(ONBOARDING_COMPLETED_KEY)).toBe('1');
		expect(isOnboardingCompleted(storage)).toBe(true);

		clearOnboardingCompleted(storage);
		expect(isOnboardingCompleted(storage)).toBe(false);

		markPushAsked(storage);
		expect(storage.getItem(PUSH_ASKED_KEY)).toBe(PUSH_ASKED_VALUE);
		expect(PUSH_ASKED_VALUE).toBe('yes');

		const broken = createThrowingStorage();
		expect(isOnboardingCompleted(broken)).toBe(false);
		expect(() => markOnboardingCompleted(broken)).not.toThrow();
		expect(() => clearOnboardingCompleted(broken)).not.toThrow();
		expect(() => markPushAsked(broken)).not.toThrow();
	});
});

describe('first-run bilingual copy rules', () => {
	const locales = ['ko', 'en'] as const;

	test('every title has exactly one emphasized phrase and no trailing period', () => {
		for (const locale of locales) {
			const titles = firstRunMessages[locale].titles;
			for (const [key, lines] of Object.entries(titles)) {
				expect(emphasisCount(lines), `${locale}.titles.${key} emphasis count`).toBe(1);
				expect(flattenTitle(lines).endsWith('.'), `${locale}.titles.${key} trailing period`).toBe(false);
			}
		}
	});

	test('every Kim Intern speech bubble line ends with a period', () => {
		for (const locale of locales) {
			const speech = firstRunMessages[locale].speech;
			for (const [key, line] of Object.entries(speech)) {
				expect(line.endsWith('.'), `${locale}.speech.${key}: "${line}"`).toBe(true);
			}
		}
	});

	test('intro 5 anywhere card carries Laptop -> Phone handoff copy in both locales', () => {
		expect(firstRunMessages.ko.cards.anywhere.laptopTitle).toBe('노트북');
		expect(firstRunMessages.ko.cards.anywhere.phoneTitle).toBe('휴대폰');
		expect(firstRunMessages.ko.cards.anywhere.doneReply).toBe('예시상사에 메일로 보냈습니다.');
		expect(firstRunMessages.ko.cards.anywhere.fileName).toBe('견적서.pdf');
		expect(firstRunMessages.ko.cards.anywhere.fileSize).toBe('184 KB');

		expect(firstRunMessages.en.cards.anywhere.laptopTitle).toBe('Laptop');
		expect(firstRunMessages.en.cards.anywhere.phoneTitle).toBe('Phone');
		expect(firstRunMessages.en.cards.anywhere.doneReply).toBe('Emailed to Example Co.');
		expect(firstRunMessages.en.cards.anywhere.fileName).toBe('Quote.pdf');
		expect(firstRunMessages.en.cards.anywhere.fileSize).toBe('184 KB');
	});

	test('copy uses only sample company and member names', () => {
		const koText = JSON.stringify(firstRunMessages.ko);
		expect(koText).toContain('박예시');
		expect(koText).toContain('최견본');
		expect(koText).toContain('예시상사');

		const enSenders = firstRunMessages.en.cards.notify.items
			.filter((item) => !item.isAgent)
			.map((item) => item.sender);
		expect(enSenders.every((sender) => sender.includes('Example') || sender.includes('Sample'))).toBe(true);
	});
});

describe('buddy module SSR safety and limb geometry', () => {
	test('forms module exposes all six forms without touching document at import time', () => {
		expect(Object.keys(FORMS).sort()).toEqual(['bell', 'camera', 'company', 'lock', 'mic', 'stand']);
	});

	test('within clamps reach so limbs never stretch and handles zero distance', () => {
		const clamped = within({ x: 0, y: 0 }, { x: 300, y: 400 }, 124);
		expect(Math.hypot(clamped.x, clamped.y)).toBeCloseTo(124, 5);
		expect(within({ x: 10, y: 20 }, { x: 10, y: 20 }, 124)).toEqual({ x: 10, y: 20 });
		expect(within({ x: 0, y: 0 }, { x: 30, y: 40 }, 124)).toEqual({ x: 30, y: 40 });
	});
});
