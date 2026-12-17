import { MicVAD } from '@ricky0123/vad-web';
import vadPackage from '@ricky0123/vad-web/package.json';
import { fbankSampleRate } from './kaldi-fbank';
import { onnxRuntimeAssetPath } from './onnx-runtime';
import { loadVoicePrinter, secondsOf, voicePrintOf } from './voice-print';
import { wavOf } from './wav';

export type CapturedSegment = { spokenAt: Date; seconds: number; voicePrint: number[]; wav: Uint8Array };

export type VoiceListener = {
	onSpeaking: () => void;
	onSilent: () => void;
	onSegment: (segment: CapturedSegment) => void;
};

const pauseThatEndsAnUtteranceMilliseconds = 600;
const shortestUtteranceMilliseconds = 300;
const speechKeptBeforeTheStartMilliseconds = 300;

export class VoiceCapture {
	private speechStartedAt = new Date();
	private delivered: Promise<void> = Promise.resolve();

	private constructor(
		private readonly detector: MicVAD,
		private readonly listener: VoiceListener
	) {}

	static async start(listener: VoiceListener): Promise<VoiceCapture> {
		void loadVoicePrinter().catch((failure: unknown) => console.warn('the voice print model did not load', failure));
		const stream = await openMicrophone();
		let capture: VoiceCapture | null = null;
		const detector = await MicVAD.new({
			model: 'v5',
			baseAssetPath: `https://cdn.jsdelivr.net/npm/@ricky0123/vad-web@${vadPackage.version}/dist/`,
			onnxWASMBasePath: onnxRuntimeAssetPath(),
			redemptionMs: pauseThatEndsAnUtteranceMilliseconds,
			minSpeechMs: shortestUtteranceMilliseconds,
			preSpeechPadMs: speechKeptBeforeTheStartMilliseconds,
			getStream: () => Promise.resolve(stream),
			pauseStream: () => Promise.resolve(),
			resumeStream: () => Promise.resolve(stream),
			onSpeechStart: () => capture?.noteSpeechStart(),
			onSpeechRealStart: () => listener.onSpeaking(),
			onVADMisfire: () => listener.onSilent(),
			onSpeechEnd: (samples) => capture?.deliver(samples),
			startOnLoad: false
		});
		capture = new VoiceCapture(detector, listener);
		await detector.start();
		return capture;
	}

	pause(): Promise<void> {
		return this.detector.pause();
	}

	resume(): Promise<void> {
		return this.detector.start();
	}

	stop(): Promise<void> {
		return this.detector.destroy();
	}

	private noteSpeechStart(): void {
		this.speechStartedAt = new Date(Date.now() - speechKeptBeforeTheStartMilliseconds);
	}

	private deliver(samples: Float32Array): void {
		const spokenAt = this.speechStartedAt;
		this.delivered = this.delivered.then(async () => {
			const voicePrint = await voicePrintOf(samples);
			this.listener.onSegment({ spokenAt, seconds: secondsOf(samples), voicePrint, wav: wavOf(samples, fbankSampleRate) });
		});
	}
}

function openMicrophone(): Promise<MediaStream> {
	return navigator.mediaDevices.getUserMedia({
		audio: { channelCount: 1, echoCancellation: true, autoGainControl: true, noiseSuppression: true }
	});
}
