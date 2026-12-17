import { echoCancelledOutputOf } from './echo-cancelled-output';

const schedulingLeadSeconds = 0.05;

export class SpeechPlayback {
	speakingKey = $state<string | null>(null);

	private context: AudioContext | null = null;
	private output: AudioNode | null = null;
	private nextStartAt = 0;
	private readonly playing = new Set<AudioBufferSourceNode>();
	private readonly heardAudio = new Map<string, AudioBuffer[]>();

	async open(): Promise<void> {
		this.context ??= new AudioContext();
		await this.context.resume();
		this.output ??= await echoCancelledOutputOf(this.context);
	}

	enqueue(utteranceKey: string, sampleRate: number, pcm: Uint8Array): void {
		const context = this.context;
		if (context === null) return;
		const buffer = bufferOf(context, pcm, sampleRate);
		this.heardAudio.set(utteranceKey, [...(this.heardAudio.get(utteranceKey) ?? []), buffer]);
		this.schedule(context, utteranceKey, buffer);
	}

	replay(utteranceKey: string): boolean {
		const buffers = this.heardAudio.get(utteranceKey);
		const context = this.context;
		if (!buffers?.length || context === null) return false;
		this.stop();
		for (const buffer of buffers) this.schedule(context, utteranceKey, buffer);
		return true;
	}

	stop(): void {
		for (const source of this.playing) {
			source.onended = null;
			source.stop();
		}
		this.playing.clear();
		this.nextStartAt = 0;
		this.speakingKey = null;
	}

	close(): void {
		this.stop();
		void this.context?.close();
		this.context = null;
	}

	private schedule(context: AudioContext, utteranceKey: string, buffer: AudioBuffer): void {
		const source = context.createBufferSource();
		source.buffer = buffer;
		source.connect(this.output ?? context.destination);
		const startAt = Math.max(context.currentTime + schedulingLeadSeconds, this.nextStartAt);
		this.nextStartAt = startAt + buffer.duration;
		source.onended = () => this.finish(source);
		this.playing.add(source);
		this.speakingKey = utteranceKey;
		source.start(startAt);
	}

	private finish(source: AudioBufferSourceNode): void {
		this.playing.delete(source);
		if (this.playing.size === 0) this.speakingKey = null;
	}
}

function bufferOf(context: AudioContext, pcm: Uint8Array, sampleRate: number): AudioBuffer {
	const samples = new Int16Array(pcm.slice().buffer, 0, Math.floor(pcm.byteLength / 2));
	const buffer = context.createBuffer(1, Math.max(samples.length, 1), sampleRate);
	buffer.getChannelData(0).set(Float32Array.from(samples, (sample) => sample / 32_768));
	return buffer;
}
