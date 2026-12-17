import { describe, expect, test } from 'bun:test';
import { kaldiFbank } from '../../../src/lib/interpretation/voice/kaldi-fbank';
import reference from '../fixtures/kaldi-fbank.json';

const samples = Float32Array.from(
	{ length: 1600 },
	(_, index) =>
		0.3 * Math.sin((2 * Math.PI * 440 * index) / 16_000) + 0.2 * Math.sin((2 * Math.PI * 1234.5 * index) / 16_000) + 0.05 * (((index * 7919) % 1000) / 1000 - 0.5)
);

describe('filter bank features match torchaudio.compliance.kaldi.fbank, which the speaker model was trained on', () => {
	for (const window of ['povey', 'hamming'] as const) {
		test(`with the ${window} window`, () => {
			const frames = kaldiFbank(samples, window, 80);
			expect(frames.length).toBe(reference[`${window}FrameCount`]);
			reference[window].forEach((expected, frameIndex) => {
				expected.forEach((value, bin) => expect(frames[frameIndex][bin]).toBeCloseTo(value, 2));
			});
		});
	}
});
