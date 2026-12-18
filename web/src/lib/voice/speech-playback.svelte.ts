import { chosenVoice, spokenAudioOf } from './speech';

class SpeechPlayback {
	speakingMessageID = $state<string | null>(null);
	#audio: HTMLAudioElement | null = null;

	async speak(messageID: string, markdown: string): Promise<void> {
		this.stop();
		this.speakingMessageID = messageID;
		const audio = await spokenAudioOf(markdown, await chosenVoice());
		if (!audio || this.speakingMessageID !== messageID) return;
		const address = URL.createObjectURL(audio);
		const player = new Audio(address);
		this.#audio = player;
		player.onended = () => this.#finish(player, address);
		player.onerror = () => this.#finish(player, address);
		await player.play();
	}

	stop(): void {
		this.#audio?.pause();
		this.#audio = null;
		this.speakingMessageID = null;
	}

	#finish(player: HTMLAudioElement, address: string): void {
		URL.revokeObjectURL(address);
		if (this.#audio !== player) return;
		this.#audio = null;
		this.speakingMessageID = null;
	}
}

export const speechPlayback = new SpeechPlayback();
