import { chosenVoice, spokenAudioOf } from './speech';
import { recordingSampleRate, wavOf } from './wav';

const silentSampleCount = 160;

class SpeechPlayback {
	speakingMessageID = $state<string | null>(null);
	#player: HTMLAudioElement | null = null;
	#address = '';

	get isSpeaking(): boolean {
		return this.speakingMessageID !== null;
	}

	// Safari plays sound outside a press only on an element a press already played: https://webkit.org/blog/7734/auto-play-policy-changes-for-macos/
	prepareDuringPress(): void {
		this.stop();
		const silence = new Blob([wavOf(new Float32Array(silentSampleCount), recordingSampleRate)], { type: 'audio/wav' });
		this.#play(silence).catch((failure) => console.warn('this browser may not read an answer aloud', failure));
	}

	async speak(messageID: string, markdown: string): Promise<void> {
		this.stop();
		this.speakingMessageID = messageID;
		try {
			const audio = await spokenAudioOf(markdown, await chosenVoice());
			if (this.speakingMessageID !== messageID) return;
			if (audio) await this.#play(audio);
			else this.stop();
		} catch (failure) {
			if (this.speakingMessageID !== messageID) return;
			console.warn('the answer was not read aloud', failure);
			this.stop();
		}
	}

	stop(): void {
		this.#player?.pause();
		URL.revokeObjectURL(this.#address);
		this.speakingMessageID = null;
	}

	#play(audio: Blob): Promise<void> {
		this.#player ??= this.#createPlayer();
		this.#address = URL.createObjectURL(audio);
		this.#player.src = this.#address;
		return this.#player.play();
	}

	#createPlayer(): HTMLAudioElement {
		const player = new Audio();
		player.onended = () => this.stop();
		player.onerror = () => this.stop();
		return player;
	}
}

export const speechPlayback = new SpeechPlayback();
