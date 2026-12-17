import { echoCancelledOutputOf } from './echo-cancelled-output';

type Sentence = { utteranceKey: string; sentenceIndex: number; buffer: AudioBuffer };

const echoTailMilliseconds = 400;

export class SpeechPlayback {
	speakingKey = $state<string | null>(null);

	private context: AudioContext | null = null;
	private output: AudioNode | null = null;
	private lastIdleAt = 0;
	private queue: Sentence[] = [];
	private playing: AudioBufferSourceNode | null = null;
	private readonly spokenSentences = new Map<string, Sentence[]>();

	async open(): Promise<void> {
		this.context ??= new AudioContext();
		await this.context.resume();
		this.output ??= await echoCancelledOutputOf(this.context);
	}

	wasPlayingAt(moment: Date): boolean {
		return this.speakingKey !== null || moment.getTime() <= this.lastIdleAt + echoTailMilliseconds;
	}

	enqueue(utteranceKey: string, sentenceIndex: number, sampleRate: number, pcm: Uint8Array): void {
		const context = this.context;
		if (context === null) return;
		const sentence = { utteranceKey, sentenceIndex, buffer: bufferOf(context, pcm, sampleRate) };
		this.spokenSentences.set(utteranceKey, [...(this.spokenSentences.get(utteranceKey) ?? []), sentence]);
		this.queue = [...this.queue, sentence];
		if (this.playing === null) this.playNext();
	}

	replay(utteranceKey: string): boolean {
		const sentences = this.spokenSentences.get(utteranceKey);
		if (!sentences?.length) return false;
		this.stop();
		this.queue = [...sentences].sort((first, second) => first.sentenceIndex - second.sentenceIndex);
		this.playNext();
		return true;
	}

	stop(): void {
		this.queue = [];
		const playing = this.playing;
		this.playing = null;
		if (playing !== null) {
			playing.onended = null;
			playing.stop();
		}
		this.becomeIdle();
	}

	close(): void {
		this.stop();
		void this.context?.close();
		this.context = null;
	}

	private playNext(): void {
		const [next, ...rest] = this.queue;
		const context = this.context;
		if (next === undefined || context === null) return this.becomeIdle();
		this.queue = rest;
		const source = context.createBufferSource();
		source.buffer = next.buffer;
		source.connect(this.output ?? context.destination);
		source.onended = () => {
			this.playing = null;
			this.playNext();
		};
		this.playing = source;
		this.speakingKey = next.utteranceKey;
		source.start();
	}

	private becomeIdle(): void {
		if (this.speakingKey === null) return;
		this.speakingKey = null;
		this.lastIdleAt = Date.now();
	}
}

function bufferOf(context: AudioContext, pcm: Uint8Array, sampleRate: number): AudioBuffer {
	const samples = new Int16Array(pcm.buffer, pcm.byteOffset, Math.floor(pcm.byteLength / 2));
	const buffer = context.createBuffer(1, Math.max(samples.length, 1), sampleRate);
	buffer.getChannelData(0).set(Float32Array.from(samples, (sample) => sample / 32_768));
	return buffer;
}
