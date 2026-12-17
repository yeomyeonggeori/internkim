import { fbankSampleRate, kaldiFbank, meanNormalized } from './kaldi-fbank';
import { onnxRuntime, onnxRuntimeAssetPath } from './onnx-runtime';

export const voicePrintModelURL = 'https://huggingface.co/Wespeaker/wespeaker-voxceleb-resnet34-LM/resolve/main/voxceleb_resnet34_LM.onnx';

const melBinCount = 80;
const int16Scale = 32_768;

let loadedSession: Promise<onnxRuntime.InferenceSession> | null = null;

export function loadVoicePrinter(): Promise<onnxRuntime.InferenceSession> {
	onnxRuntime.env.wasm.wasmPaths = onnxRuntimeAssetPath();
	loadedSession ??= onnxRuntime.InferenceSession.create(voicePrintModelURL, { executionProviders: ['wasm'] });
	return loadedSession;
}

export async function voicePrintOf(samples: Float32Array): Promise<number[]> {
	const session = await loadVoicePrinter();
	const frames = meanNormalized(kaldiFbank(samples.map((sample) => sample * int16Scale), 'hamming', melBinCount));
	if (frames.length === 0) return [];
	const features = new Float32Array(frames.length * melBinCount);
	frames.forEach((frame, index) => features.set(frame, index * melBinCount));
	const output = await session.run({ [session.inputNames[0]]: new onnxRuntime.Tensor('float32', features, [1, frames.length, melBinCount]) });
	return unitLength(Array.from(output[session.outputNames[0]].data, Number));
}

export function voicePrintOfSpeech(pcm: Uint8Array, sampleRate: number): Promise<number[]> {
	const samples = new Int16Array(pcm.buffer, pcm.byteOffset, Math.floor(pcm.byteLength / 2));
	const ratio = sampleRate / fbankSampleRate;
	const resampled = Float32Array.from({ length: Math.floor(samples.length / ratio) }, (_, index) => samples[Math.floor(index * ratio)] / int16Scale);
	return voicePrintOf(resampled);
}

export function secondsOf(samples: Float32Array): number {
	return samples.length / fbankSampleRate;
}

function unitLength(vector: number[]): number[] {
	const length = Math.hypot(...vector);
	return length === 0 ? vector : vector.map((value) => value / length);
}
