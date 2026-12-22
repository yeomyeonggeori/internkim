import { isInsideTauriPhoneShell } from '$lib/native-shell/shell';
import { readSpeechStatus, transcribed } from './speech';
import { startRecording, type RecordingSession } from './recording';

export type VoiceState = 'unavailable' | 'preparing' | 'ready' | 'recording' | 'transcribing' | 'failed';

const statusPollMilliseconds = 3000;
const longestRecordingMilliseconds = 120_000;
const risingShare = 0.5;
const fallingShare = 0.15;

export class VoiceInput {
	state = $state<VoiceState>('unavailable');
	fraction = $state(0);
	level = $state(0);
	#session: RecordingSession | null = null;
	#poll: ReturnType<typeof setTimeout> | undefined;
	#frame = 0;
	#cutoff: ReturnType<typeof setTimeout> | undefined;
	#isWatching = false;

	constructor(private readonly heard: (text: string) => Promise<void>) {}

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
		else if (this.state === 'recording') void this.#hear();
		else if (this.state === 'failed') this.state = 'ready';
	}

	async #readStatus(): Promise<void> {
		const status = await readSpeechStatus().catch(() => null);
		if (!this.#isWatching || this.state === 'recording' || this.state === 'transcribing') return;
		if (!status || status.state === 'failed') return void (this.state = 'unavailable');
		this.fraction = status.fraction;
		this.state = status.state;
		if (status.state === 'preparing') this.#poll = setTimeout(() => void this.#readStatus(), statusPollMilliseconds);
	}

	async #record(): Promise<void> {
		try {
			this.#session = await startRecording();
		} catch {
			this.state = 'failed';
			return;
		}
		this.state = 'recording';
		this.level = 0;
		this.#followLevel();
		this.#cutoff = setTimeout(() => void this.#hear(), longestRecordingMilliseconds);
	}

	#followLevel(): void {
		const session = this.#session;
		if (!session) return;
		const heard = session.level();
		this.level += (heard - this.level) * (heard > this.level ? risingShare : fallingShare);
		this.#frame = requestAnimationFrame(() => this.#followLevel());
	}

	async #hear(): Promise<void> {
		const session = this.#session;
		if (!session) return;
		this.#stopFollowing();
		this.state = 'transcribing';
		try {
			const text = await transcribed(await session.finish());
			if (!text) throw new Error('nothing was heard');
			await this.heard(text);
			this.state = 'ready';
		} catch {
			this.state = 'failed';
		}
	}

	#stopFollowing(): void {
		cancelAnimationFrame(this.#frame);
		clearTimeout(this.#cutoff);
		this.#session = null;
		this.level = 0;
	}

	#stopRecording(): void {
		this.#session?.cancel();
		this.#stopFollowing();
	}
}
