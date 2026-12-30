import { isInsideTauriPhoneShell } from '$lib/native-shell/shell';
import { currentLocale } from '$lib/i18n/locale.svelte';
import { readSpeechStatus, transcribed, type SpeechLanguage } from './speech';
import { hearsWithoutTheHost, startListening } from './listening';
import type { Listening } from './spoken-words';
import { speechPlayback } from './speech-playback.svelte';

export type VoiceState = 'unavailable' | 'preparing' | 'ready' | 'recording' | 'transcribing' | 'failed';

const statusPollMilliseconds = 3000;
const longestRecordingMilliseconds = 120_000;
const levelMilliseconds = 60;
const longestLevelCount = 400;

export class VoiceInput {
	state = $state<VoiceState>('unavailable');
	fraction = $state(0);
	levels = $state.raw<readonly number[]>([]);
	seconds = $state(0);
	words = $state('');
	#hostLanguages: readonly SpeechLanguage[] = [];
	#listening: Listening | null = null;
	#poll: ReturnType<typeof setTimeout> | undefined;
	#meter: ReturnType<typeof setInterval> | undefined;
	#cutoff: ReturnType<typeof setTimeout> | undefined;
	#isWatching = false;

	constructor(private readonly heard: (text: string) => Promise<void>) {}

	get isListening(): boolean {
		return this.state === 'recording' || this.state === 'transcribing';
	}

	watch(): () => void {
		if (isInsideTauriPhoneShell() && !hearsWithoutTheHost()) return () => {};
		this.#isWatching = true;
		if (hearsWithoutTheHost()) this.state = 'ready';
		void this.#readStatus();
		return () => {
			this.#isWatching = false;
			clearTimeout(this.#poll);
			this.#stopListening();
		};
	}

	press(): void {
		if (this.state === 'ready') void this.#record();
		else if (this.state === 'failed') this.state = 'ready';
	}

	finish(): void {
		if (this.state === 'recording') void this.#hear();
	}

	cancel(): void {
		if (this.state !== 'recording') return;
		this.#stopListening();
		this.state = 'ready';
	}

	async #readStatus(): Promise<void> {
		const status = await readSpeechStatus().catch(() => null);
		if (!this.#isWatching) return;
		this.#hostLanguages = status?.languages ?? [];
		if (status?.state === 'preparing') this.#poll = setTimeout(() => void this.#readStatus(), statusPollMilliseconds);
		if (hearsWithoutTheHost() || this.isListening) return;
		this.fraction = status?.fraction ?? 0;
		this.state = !status || status.state === 'failed' ? 'unavailable' : status.state;
	}

	async #record(): Promise<void> {
		speechPlayback.prepareDuringPress();
		this.words = '';
		try {
			this.#listening = await startListening({
				locale: currentLocale.value,
				hearWords: (words) => (this.words = words),
				transcribe: (recording) => transcribed(recording, this.#hostLanguage())
			});
		} catch {
			this.state = 'failed';
			return;
		}
		this.state = 'recording';
		this.#followLevel(this.#listening);
		this.#cutoff = setTimeout(() => void this.#hear(), longestRecordingMilliseconds);
	}

	#hostLanguage(): SpeechLanguage | undefined {
		return this.#hostLanguages.find((language) => language === currentLocale.value);
	}

	#followLevel(listening: Listening): void {
		const startedAt = Date.now();
		this.levels = [];
		this.seconds = 0;
		this.#meter = setInterval(() => {
			this.levels = [...this.levels, listening.level()].slice(-longestLevelCount);
			this.seconds = Math.floor((Date.now() - startedAt) / 1000);
		}, levelMilliseconds);
	}

	async #hear(): Promise<void> {
		const listening = this.#listening;
		if (!listening) return;
		this.#stopFollowing();
		this.state = 'transcribing';
		try {
			const text = await listening.finish();
			if (!text) throw new Error('nothing was heard');
			await this.heard(text);
			this.state = 'ready';
		} catch {
			this.state = 'failed';
		}
	}

	#stopFollowing(): void {
		clearInterval(this.#meter);
		clearTimeout(this.#cutoff);
		this.#listening = null;
	}

	#stopListening(): void {
		this.#listening?.cancel();
		this.#stopFollowing();
	}
}
