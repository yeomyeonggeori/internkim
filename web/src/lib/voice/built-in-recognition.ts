import type { Locale } from '$lib/i18n/locale';

type Recognizer = {
	lang: string;
	continuous: boolean;
	interimResults: boolean;
	onresult: ((event: { results: SpeechRecognitionResultList }) => void) | null;
	onerror: ((event: { error: string }) => void) | null;
	onend: (() => void) | null;
	start: (track: MediaStreamTrack) => void;
	stop: () => void;
	abort: () => void;
};

declare global {
	interface Window {
		SpeechRecognition?: new () => Recognizer;
		webkitSpeechRecognition?: new () => Recognizer;
	}
}

const recognizedLanguages: Record<Locale, string> = { ko: 'ko-KR', en: 'en-US' };
const longestWaitForLastWordsMilliseconds = 3000;

export function hasBuiltInRecognition(): boolean {
	return recognizerHere() !== undefined;
}

export function startBuiltInRecognition(track: MediaStreamTrack, locale: Locale, hearWords: (words: string) => void): BuiltInRecognition | undefined {
	const Recognizer = recognizerHere();
	return Recognizer && new BuiltInRecognition(new Recognizer(), track, locale, hearWords);
}

function recognizerHere(): (new () => Recognizer) | undefined {
	// Android gives the microphone to one app at a time, and its recognizer is another app: https://developer.android.com/media/platform/sharing-audio-input
	if (/android/i.test(navigator.userAgent)) return undefined;
	return window.SpeechRecognition ?? window.webkitSpeechRecognition;
}

export class BuiltInRecognition {
	#earlierWords = '';
	#currentWords = '';
	#isFinishing = false;
	#hasFailed = false;
	#end = (): void => {};
	readonly #ended = new Promise<void>((resolve) => (this.#end = resolve));

	constructor(
		private readonly recognizer: Recognizer,
		private readonly track: MediaStreamTrack,
		locale: Locale,
		hearWords: (words: string) => void
	) {
		recognizer.lang = recognizedLanguages[locale];
		recognizer.continuous = true;
		recognizer.interimResults = true;
		recognizer.onresult = ({ results }) => {
			this.#currentWords = wordsIn(results);
			hearWords(this.#words);
		};
		recognizer.onerror = ({ error }) => {
			if (error === 'no-speech') return;
			this.#hasFailed = true;
			hearWords('');
		};
		recognizer.onend = () => this.#resumeOrEnd();
		recognizer.start(track);
	}

	async finish(): Promise<string> {
		this.#isFinishing = true;
		this.recognizer.stop();
		await Promise.race([this.#ended, new Promise((resolve) => setTimeout(resolve, longestWaitForLastWordsMilliseconds))]);
		return this.#hasFailed ? '' : this.#words;
	}

	cancel(): void {
		this.#isFinishing = true;
		this.recognizer.abort();
	}

	get #words(): string {
		return `${this.#earlierWords} ${this.#currentWords}`.trim();
	}

	#resumeOrEnd(): void {
		if (this.#isFinishing || this.#hasFailed || this.track.readyState === 'ended') return this.#end();
		this.#earlierWords = this.#words;
		this.#currentWords = '';
		this.recognizer.start(this.track);
	}
}

function wordsIn(results: SpeechRecognitionResultList): string {
	return Array.from(results, (result) => (result.isFinal ? `${result[0].transcript} ` : result[0].transcript))
		.join('')
		.replace(/\s+/g, ' ')
		.trim();
}
