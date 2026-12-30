import type { Locale } from '$lib/i18n/locale';

export type Listening = { level?: () => number; finish: () => Promise<string>; cancel: () => void };

export const recognizedLanguages: Record<Locale, string> = { ko: 'ko-KR', en: 'en-US' };

const longestWaitForLastWordsMilliseconds = 3000;

export function lastWordsAreOverdue(): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, longestWaitForLastWordsMilliseconds));
}
