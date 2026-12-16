import { recordingSampleRate, wavOf } from './wav';

export type RecordingSession = { finish: () => Promise<Blob>; cancel: () => void; level: () => number };

export async function startRecording(): Promise<RecordingSession> {
	const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
	const recorder = new MediaRecorder(stream);
	const chunks: Blob[] = [];
	recorder.ondataavailable = (event) => chunks.push(event.data);
	const stopped = new Promise<void>((resolve) => (recorder.onstop = () => resolve()));
	const meter = meterOf(stream);
	recorder.start();
	const stop = async () => {
		recorder.stop();
		await stopped;
		stream.getTracks().forEach((track) => track.stop());
		await meter.close();
	};
	return {
		finish: async () => {
			await stop();
			return wavRecordingOf(new Blob(chunks, { type: recorder.mimeType }));
		},
		cancel: () => void stop(),
		level: meter.level
	};
}

function meterOf(stream: MediaStream): { level: () => number; close: () => Promise<void> } {
	const context = new AudioContext();
	const analyser = context.createAnalyser();
	analyser.fftSize = 512;
	context.createMediaStreamSource(stream).connect(analyser);
	const samples = new Float32Array(analyser.fftSize);
	return {
		level: () => {
			analyser.getFloatTimeDomainData(samples);
			const meanSquare = samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length;
			return Math.min(1, Math.sqrt(meanSquare) * 4);
		},
		close: () => context.close()
	};
}

async function wavRecordingOf(blob: Blob): Promise<Blob> {
	const samples = await monoSamplesAt(recordingSampleRate, await blob.arrayBuffer());
	return new Blob([wavOf(samples, recordingSampleRate)], { type: 'audio/wav' });
}

async function monoSamplesAt(sampleRate: number, encoded: ArrayBuffer): Promise<Float32Array> {
	const context = new AudioContext();
	const decoded = await context.decodeAudioData(encoded).finally(() => context.close());
	const resampler = new OfflineAudioContext(1, Math.ceil(decoded.duration * sampleRate), sampleRate);
	const source = resampler.createBufferSource();
	source.buffer = decoded;
	source.connect(resampler.destination);
	source.start();
	return (await resampler.startRendering()).getChannelData(0);
}
