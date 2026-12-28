export const ONBOARDING_COMPLETED_KEY = 'internkim.onboarding.completed';
export const PUSH_ASKED_KEY = 'internkim.push.asked';
export const PUSH_ASKED_VALUE = 'yes';

export type OnboardingStepId = 'hello' | 'request' | 'menu' | 'memory' | 'anywhere' | 'notify' | 'permission';

export const ALL_STEPS: readonly OnboardingStepId[] = [
	'hello',
	'request',
	'menu',
	'memory',
	'anywhere',
	'notify',
	'permission'
];

export const STORY_STEPS: readonly OnboardingStepId[] = ['hello', 'request', 'menu', 'memory', 'anywhere'];

export const AUTO_ADVANCE_SECONDS: Partial<Record<OnboardingStepId, number>> = {
	request: 8,
	menu: 5,
	memory: 5
};

export type OnboardingVisibilityInput = {
	isBrowser: boolean;
	isNativeApp: boolean;
	isEmbedded: boolean;
	isSignedIn: boolean;
	usesAuthGate: boolean;
	isCompleted: boolean;
	forcePreview: boolean;
};

export function shouldShowFirstRunOnboarding(input: OnboardingVisibilityInput): boolean {
	if (!input.isBrowser || input.isEmbedded) return false;
	if (input.forcePreview) return true;
	return input.isNativeApp && !input.isSignedIn && input.usesAuthGate && !input.isCompleted;
}

export function nextStepOf(step: OnboardingStepId): OnboardingStepId | 'done' {
	const index = ALL_STEPS.indexOf(step);
	if (index < 0 || index === ALL_STEPS.length - 1) return 'done';
	return ALL_STEPS[index + 1];
}

export function previousStepOf(step: OnboardingStepId): OnboardingStepId | null {
	const index = ALL_STEPS.indexOf(step);
	if (index <= 0) return null;
	return ALL_STEPS[index - 1];
}

export function isPreviewRequested(search: string): boolean {
	try {
		return new URLSearchParams(search).get('onboarding') === '1';
	} catch {
		return false;
	}
}

type ReadableStorage = Pick<Storage, 'getItem'>;
type WritableStorage = Pick<Storage, 'setItem'>;
type RemovableStorage = Pick<Storage, 'removeItem'>;

function browserStorage(): Storage | null {
	try {
		return typeof window === 'undefined' ? null : window.localStorage;
	} catch {
		return null;
	}
}

export function isOnboardingCompleted(storage: ReadableStorage | null | undefined = browserStorage()): boolean {
	if (!storage) return false;
	try {
		return storage.getItem(ONBOARDING_COMPLETED_KEY) === '1';
	} catch {
		return false;
	}
}

export function markOnboardingCompleted(storage: WritableStorage | null | undefined = browserStorage()): void {
	if (!storage) return;
	try {
		storage.setItem(ONBOARDING_COMPLETED_KEY, '1');
	} catch {
		return;
	}
}

export function clearOnboardingCompleted(storage: RemovableStorage | null | undefined = browserStorage()): void {
	if (!storage) return;
	try {
		storage.removeItem(ONBOARDING_COMPLETED_KEY);
	} catch {
		return;
	}
}

export function markPushAsked(storage: WritableStorage | null | undefined = browserStorage()): void {
	if (!storage) return;
	try {
		storage.setItem(PUSH_ASKED_KEY, PUSH_ASKED_VALUE);
	} catch {
		return;
	}
}
