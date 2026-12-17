import { MicVAD } from '@ricky0123/vad-web';
import vadPackage from '@ricky0123/vad-web/package.json';
import { fbankSampleRate } from './kaldi-fbank';
import { onnxRuntimeAssetPath } from './onnx-runtime';
import { loadVoicePrinter, secondsOf, voicePrintOf } from './voice-print';
import { wavOf } from './wav';

export type CapturedSegment = { sequence: number; spokenAt: Date; seconds: number; voicePrint: number[]; wav: Uint8Array };

export type VoiceListener = {
	onSpeech: (sequence: number, pcm: Uint8Array) => void;
	onSilent: (sequence: number) => void;
	onSegment: (segment: CapturedSegment) => void;
};

const pauseThatEndsAnUtteranceMilliseconds = 700;
const shortestUtteranceMilliseconds = 300;
const speechKeptBeforeTheStartMilliseconds = 300;
const streamedChunkSamples = fbankSampleRate / 10;

export class VoiceCapture {
	private speechStartedAt = new Date();
	private sequence = 0;
	private isStreaming = false;
	private recentFrames: Float32Array[] = [];
	private unsentSamples: Float32Array[] = [];
	private delivered: Promise<void> = Promise.resolve();

	private constructor(private readonly listener: VoiceListener) {}

	private detector: MicVAD | null = null;

	static async start(listener: VoiceListener): Promise<VoiceCapture> {
		void loadVoicePrinter().catch((failure: unknown) => console.warn('the voice print model did not load', failure));
		const stream = await openMicrophone();
		const capture = new VoiceCapture(listener);
		capture.detector = await MicVAD.new({
			model: 'v5',
			baseAssetPath: `https://cdn.jsdelivr.net/npm/@ricky0123/vad-web@${vadPackage.version}/dist/`,
			onnxWASMBasePath: onnxRuntimeAssetPath(),
			redemptionMs: pauseThatEndsAnUtteranceMilliseconds,
			minSpeechMs: shortestUtteranceMilliseconds,
			preSpeechPadMs: speechKeptBeforeTheStartMilliseconds,
			getStream: () => Promise.resolve(stream),
			pauseStream: () => Promise.resolve(),
			resumeStream: () => Promise.resolve(stream),
			onFrameProcessed: (_probabilities, frame) => capture.hearFrame(frame),
			onSpeechStart: () => capture.startStreaming(),
			onVADMisfire: () => capture.stopStreaming(true),
			onSpeechEnd: (samples) => capture.deliver(samples),
			startOnLoad: false
		});
		await capture.detector.start();
		return capture;
	}

	pause(): Promise<void> {
		if (this.isStreaming) this.stopStreaming(true);
		return this.detector?.pause() ?? Promise.resolve();
	}

	resume(): Promise<void> {
		return this.detector?.start() ?? Promise.resolve();
	}

	stop(): Promise<void> {
		return this.detector?.destroy() ?? Promise.resolve();
	}

	private hearFrame(frame: Float32Array): void {
		if (!this.isStreaming) {
			this.recentFrames = [...this.recentFrames, frame].slice(-framesKeptBeforeTheStart(frame.length));
			return;
		}
		this.unsentSamples.push(frame);
		if (this.unsentSamples.reduce((sum, samples) => sum + samples.length, 0) >= streamedChunkSamples) this.sendUnsent();
	}

	private startStreaming(): void {
		this.sequence += 1;
		this.speechStartedAt = new Date(Date.now() - speechKeptBeforeTheStartMilliseconds);
		this.isStreaming = true;
		this.unsentSamples = this.recentFrames;
		this.recentFrames = [];
		this.sendUnsent();
	}

	private stopStreaming(isMisfire: boolean): void {
		this.sendUnsent();
		this.isStreaming = false;
		if (isMisfire) this.listener.onSilent(this.sequence);
	}

	private sendUnsent(): void {
		if (this.unsentSamples.length === 0) return;
		const merged = new Float32Array(this.unsentSamples.reduce((sum, samples) => sum + samples.length, 0));
		let offset = 0;
		for (const samples of this.unsentSamples) {
			merged.set(samples, offset);
			offset += samples.length;
		}
		this.unsentSamples = [];
		this.listener.onSpeech(this.sequence, pcmOf(merged));
	}

	private deliver(samples: Float32Array): void {
		this.stopStreaming(false);
		const { sequence, speechStartedAt: spokenAt } = this;
		this.delivered = this.delivered.then(async () => {
			const voicePrint = await voicePrintOf(samples);
			this.listener.onSegment({ sequence, spokenAt, seconds: secondsOf(samples), voicePrint, wav: wavOf(samples, fbankSampleRate) });
		});
	}
}

function framesKeptBeforeTheStart(frameLength: number): number {
	return Math.max(1, Math.ceil((fbankSampleRate * speechKeptBeforeTheStartMilliseconds) / 1000 / frameLength));
}

function pcmOf(samples: Float32Array): Uint8Array {
	const pcm = new Int16Array(samples.length);
	samples.forEach((sample, index) => (pcm[index] = Math.round(Math.max(-1, Math.min(1, sample)) * 32_767)));
	return new Uint8Array(pcm.buffer);
}

function openMicrophone(): Promise<MediaStream> {
	return navigator.mediaDevices.getUserMedia({
		audio: { channelCount: 1, echoCancellation: true, autoGainControl: true, noiseSuppression: true }
	});
}
