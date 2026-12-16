import { describe, expect, test } from 'bun:test';
import { bytesOfBase64, wavOf } from '$lib/voice/wav';

describe('a recording written as WAV', () => {
	test('carries a mono 16-bit PCM header for its sample rate', () => {
		const wav = new DataView(wavOf(new Float32Array([0, 0.5, -1]), 16000).buffer);
		const text = (offset: number) => String.fromCharCode(...new Uint8Array(wav.buffer, offset, 4));
		expect([text(0), text(8), text(12), text(36)]).toEqual(['RIFF', 'WAVE', 'fmt ', 'data']);
		expect(wav.getUint16(22, true)).toBe(1);
		expect(wav.getUint32(24, true)).toBe(16000);
		expect(wav.getUint16(34, true)).toBe(16);
		expect(wav.getUint32(40, true)).toBe(6);
	});

	test('keeps each sample, clamping what is louder than full scale', () => {
		const wav = new DataView(wavOf(new Float32Array([0.5, -2]), 16000).buffer);
		expect(wav.getInt16(44, true)).toBe(16384);
		expect(wav.getInt16(46, true)).toBe(-32767);
	});

	test('reads base64 back into the bytes it encodes', () => {
		const bytes = new Uint8Array(70000).map((_, index) => index % 251);
		expect(bytesOfBase64(Buffer.from(bytes).toString('base64'))).toEqual(bytes);
	});
});
