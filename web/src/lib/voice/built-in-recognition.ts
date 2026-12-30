import type { Locale } from '$lib/i18n/locale';
import { lastWordsAreOverdue, recognizedLanguages, type Listening } from './spoken-words';

type Recognizer = {
	lang: string;
	continuous: boolean;
	interimResults: boolean;
	onstart: (() => void) | null;
	onresult: ((event: { results: SpeechRecognitionResultList }) => void) | null;
	onerror: ((event: { error: string }) => void) | null;
	onend: (() => void) | null;
	start: () => void;
	stop: () => void;
	abort: () => void;
};

type Listener = { hearWords: (words: string) => void; giveUp: () => void };

declare global {
	interface Window {
		SpeechRecognition?: new () => Recognizer;
		webkitSpeechRecognition?: new () => Recognizer;
	}
}

const firstChromeThatKeepsListeningOnAndroid = 157;

export function hasBuiltInRecognition(): boolean {
	return recognizerHere() !== undefined;
}

export async function listenWithTheBrowser(locale: Locale, listener: Listener): Promise<Listening> {
	const Recognizer = recognizerHere();
	if (!Recognizer) throw new Error('this browser has no speech recognition');
	const recognition = new BuiltInRecognition(new Recognizer(), locale, listener);
	await recognition.started;
	return recognition;
}

function recognizerHere(): (new () => Recognizer) | undefined {
	return window.SpeechRecognition ?? window.webkitSpeechRecognition;
}

function canKeepListening(): boolean {
	// Chrome for Android before 157 marks every partial result of a continuous session as final: https://chromium.googlesource.com/chromium/src/+/refs/tags/156.0.8078.81/content/public/android/java/src/org/chromium/content/browser/SpeechRecognitionImpl.java
	const chromeOnAndroid = navigator.userAgent.match(/Android.*Chrome\/(\d+)/);
	return !chromeOnAndroid || Number(chromeOnAndroid[1]) >= firstChromeThatKeepsListeningOnAndroid;
}

export class BuiltInRecognition implements Listening {
	#earlierWords = '';
	#currentWords = '';
	#isFinishing = false;
	#hasStarted = false;
	#failure: string | undefined;
	readonly #start = Promise.withResolvers<void>();
	#end = (): void => {};
	readonly #ended = new Promise<void>((resolve) => (this.#end = resolve));

	constructor(
		private readonly recognizer: Recognizer,
		locale: Locale,
		private readonly listener: Listener
	) {
		recognizer.lang = recognizedLanguages[locale];
		recognizer.continuous = canKeepListening();
		recognizer.interimResults = true;
		recognizer.onstart = () => {
			this.#hasStarted = true;
			this.#start.resolve();
		};
		recognizer.onresult = ({ results }) => {
			this.#currentWords = wordsIn(results);
			listener.hearWords(this.#words);
		};
		recognizer.onerror = ({ error }) => {
			if (error !== 'no-speech') this.#failure = error;
		};
		recognizer.onend = () => this.#resumeOrEnd();
		recognizer.start();
	}

	get started(): Promise<void> {
		return this.#start.promise;
	}

	async finish(): Promise<string> {
		this.#isFinishing = true;
		this.recognizer.stop();
		await Promise.race([this.#ended, lastWordsAreOverdue()]);
		return this.#words;
	}

	cancel(): void {
		this.#isFinishing = true;
		this.recognizer.abort();
	}

	get #words(): string {
		return `${this.#earlierWords} ${this.#currentWords}`.trim();
	}

	#resumeOrEnd(): void {
		if (this.#isFinishing || this.#failure) return this.#endListening();
		this.#earlierWords = this.#words;
		this.#currentWords = '';
		this.recognizer.start();
	}

	#endListening(): void {
		this.#end();
		if (!this.#hasStarted) return this.#start.reject(new Error(`the browser's speech recognition did not start: ${this.#failure}`));
		if (!this.#isFinishing && !this.#words) this.listener.giveUp();
	}
}

function wordsIn(results: SpeechRecognitionResultList): string {
	return Array.from(results, (result) => (result.isFinal ? `${result[0].transcript} ` : result[0].transcript))
		.join('')
		.replace(/\s+/g, ' ')
		.trim();
}
