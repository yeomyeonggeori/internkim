import { isInsideTauriPhoneShell } from '$lib/native-shell/shell';
import { currentLocale } from '$lib/i18n/locale.svelte';
import { readSpeechStatus, transcribed, type SpeechLanguage } from './speech';
import { startRecording, type RecordingSession } from './recording';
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
	#languages: readonly SpeechLanguage[] = [];
	#session: RecordingSession | null = null;
	#poll: ReturnType<typeof setTimeout> | undefined;
	#meter: ReturnType<typeof setInterval> | undefined;
	#cutoff: ReturnType<typeof setTimeout> | undefined;
	#isWatching = false;

	constructor(private readonly heard: (text: string) => Promise<void>) {}

	get isListening(): boolean {
		return this.state === 'recording' || this.state === 'transcribing';
	}

	watch(): () => void {
		if (isInsideTauriPhoneShell()) return () => {};
		this.#isWatching = true;
		void this.#readStatus();
		return () => {
			this.#isWatching = false;
			clearTimeout(this.#poll);
			this.#stopRecording();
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
		this.#stopRecording();
		this.state = 'ready';
	}

	async #readStatus(): Promise<void> {
		const status = await readSpeechStatus().catch(() => null);
		if (!this.#isWatching || this.state === 'recording' || this.state === 'transcribing') return;
		if (!status || status.state === 'failed') return void (this.state = 'unavailable');
		this.fraction = status.fraction;
		this.#languages = status.languages ?? [];
		this.state = status.state;
		if (status.state === 'preparing') this.#poll = setTimeout(() => void this.#readStatus(), statusPollMilliseconds);
	}

	async #record(): Promise<void> {
		speechPlayback.prepareDuringPress();
		try {
			this.#session = await startRecording();
		} catch {
			this.state = 'failed';
			return;
		}
		this.state = 'recording';
		this.#followLevel(this.#session);
		this.#cutoff = setTimeout(() => void this.#hear(), longestRecordingMilliseconds);
	}

	#spokenLanguage(): SpeechLanguage | undefined {
		return this.#languages.find((language) => language === currentLocale.value);
	}

	#followLevel(session: RecordingSession): void {
		const startedAt = Date.now();
		this.levels = [];
		this.seconds = 0;
		this.#meter = setInterval(() => {
			this.levels = [...this.levels, session.level()].slice(-longestLevelCount);
			this.seconds = Math.floor((Date.now() - startedAt) / 1000);
		}, levelMilliseconds);
	}

	async #hear(): Promise<void> {
		const session = this.#session;
		if (!session) return;
		this.#stopFollowing();
		this.state = 'transcribing';
		try {
			const text = await transcribed(await session.finish(), this.#spokenLanguage());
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
		this.#session = null;
	}

	#stopRecording(): void {
		this.#session?.cancel();
		this.#stopFollowing();
	}
}
