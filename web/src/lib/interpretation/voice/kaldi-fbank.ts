export const fbankSampleRate = 16_000;

export type FbankWindow = 'povey' | 'hamming';

const frameLength = 400;
const frameShift = 160;
const fftSize = 512;
const preemphasis = 0.97;
const lowestFrequency = 20;
const smallestEnergy = 1.1920929e-7;

export function kaldiFbank(samples: Float32Array, window: FbankWindow, melBinCount: number): Float32Array[] {
	const frameCount = samples.length < frameLength ? 0 : 1 + Math.floor((samples.length - frameLength) / frameShift);
	const weights = windowOf(window);
	const banks = melBanksOf(melBinCount);
	return Array.from({ length: frameCount }, (_, frameIndex) => {
		const power = powerSpectrumOf(preparedFrame(samples, frameIndex * frameShift, weights));
		return Float32Array.from(banks, (bank) => Math.log(Math.max(bankEnergy(bank, power), smallestEnergy)));
	});
}

export function meanNormalized(frames: Float32Array[]): Float32Array[] {
	if (frames.length === 0) return frames;
	const means = new Float64Array(frames[0].length);
	for (const frame of frames) frame.forEach((value, index) => (means[index] += value / frames.length));
	return frames.map((frame) => frame.map((value, index) => value - means[index]));
}

function windowOf(window: FbankWindow): Float64Array {
	return Float64Array.from({ length: frameLength }, (_, index) => {
		const phase = (2 * Math.PI * index) / (frameLength - 1);
		return window === 'povey' ? Math.pow(0.5 - 0.5 * Math.cos(phase), 0.85) : 0.54 - 0.46 * Math.cos(phase);
	});
}

function preparedFrame(samples: Float32Array, offset: number, weights: Float64Array): Float64Array {
	const frame = Float64Array.from(samples.subarray(offset, offset + frameLength));
	const mean = frame.reduce((sum, value) => sum + value, 0) / frameLength;
	for (let index = 0; index < frameLength; index++) frame[index] -= mean;
	for (let index = frameLength - 1; index > 0; index--) frame[index] -= preemphasis * frame[index - 1];
	frame[0] -= preemphasis * frame[0];
	return frame.map((value, index) => value * weights[index]);
}

function powerSpectrumOf(frame: Float64Array): Float64Array {
	const real = new Float64Array(fftSize);
	const imaginary = new Float64Array(fftSize);
	real.set(frame);
	transformInPlace(real, imaginary);
	return Float64Array.from({ length: fftSize / 2 + 1 }, (_, bin) => real[bin] * real[bin] + imaginary[bin] * imaginary[bin]);
}

function bankEnergy(bank: Float64Array, power: Float64Array): number {
	let energy = 0;
	for (let bin = 0; bin < bank.length; bin++) energy += bank[bin] * power[bin];
	return energy;
}

function melOf(frequency: number): number {
	return 1127 * Math.log(1 + frequency / 700);
}

function melBanksOf(count: number): Float64Array[] {
	const binWidth = fbankSampleRate / fftSize;
	const lowestMel = melOf(lowestFrequency);
	const melStep = (melOf(fbankSampleRate / 2) - lowestMel) / (count + 1);
	return Array.from({ length: count }, (_, bankIndex) => {
		const left = lowestMel + bankIndex * melStep;
		const center = left + melStep;
		const right = center + melStep;
		const bank = new Float64Array(fftSize / 2 + 1);
		for (let bin = 0; bin < fftSize / 2; bin++) {
			const mel = melOf(binWidth * bin);
			if (mel > left && mel < right) bank[bin] = mel <= center ? (mel - left) / (center - left) : (right - mel) / (right - center);
		}
		return bank;
	});
}

function transformInPlace(real: Float64Array, imaginary: Float64Array): void {
	const size = real.length;
	for (let index = 1, reversed = 0; index < size; index++) {
		let bit = size >> 1;
		for (; reversed & bit; bit >>= 1) reversed ^= bit;
		reversed ^= bit;
		if (index < reversed) {
			[real[index], real[reversed]] = [real[reversed], real[index]];
			[imaginary[index], imaginary[reversed]] = [imaginary[reversed], imaginary[index]];
		}
	}
	for (let span = 2; span <= size; span <<= 1) {
		const angle = (-2 * Math.PI) / span;
		for (let start = 0; start < size; start += span) {
			for (let offset = 0; offset < span / 2; offset++) {
				const twiddleReal = Math.cos(angle * offset);
				const twiddleImaginary = Math.sin(angle * offset);
				const even = start + offset;
				const odd = even + span / 2;
				const oddReal = real[odd] * twiddleReal - imaginary[odd] * twiddleImaginary;
				const oddImaginary = real[odd] * twiddleImaginary + imaginary[odd] * twiddleReal;
				real[odd] = real[even] - oddReal;
				imaginary[odd] = imaginary[even] - oddImaginary;
				real[even] += oddReal;
				imaginary[even] += oddImaginary;
			}
		}
	}
}
