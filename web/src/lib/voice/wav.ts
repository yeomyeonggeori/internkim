export const recordingSampleRate = 16000;

const headerBytes = 44;
const bytesPerSample = 2;

export function wavOf(samples: Float32Array, sampleRate: number): Uint8Array<ArrayBuffer> {
	const dataBytes = samples.length * bytesPerSample;
	const wav = new DataView(new ArrayBuffer(headerBytes + dataBytes));
	writeHeader(wav, dataBytes, sampleRate);
	samples.forEach((sample, index) => {
		const clamped = Math.max(-1, Math.min(1, sample));
		wav.setInt16(headerBytes + index * bytesPerSample, Math.round(clamped * 0x7fff), true);
	});
	return new Uint8Array(wav.buffer);
}

function writeHeader(wav: DataView, dataBytes: number, sampleRate: number): void {
	writeText(wav, 0, 'RIFF');
	wav.setUint32(4, headerBytes - 8 + dataBytes, true);
	writeText(wav, 8, 'WAVE');
	writeText(wav, 12, 'fmt ');
	wav.setUint32(16, 16, true);
	wav.setUint16(20, 1, true);
	wav.setUint16(22, 1, true);
	wav.setUint32(24, sampleRate, true);
	wav.setUint32(28, sampleRate * bytesPerSample, true);
	wav.setUint16(32, bytesPerSample, true);
	wav.setUint16(34, bytesPerSample * 8, true);
	writeText(wav, 36, 'data');
	wav.setUint32(40, dataBytes, true);
}

function writeText(wav: DataView, offset: number, text: string): void {
	[...text].forEach((character, index) => wav.setUint8(offset + index, character.charCodeAt(0)));
}

export function bytesOfBase64(encoded: string): Uint8Array<ArrayBuffer> {
	return Uint8Array.from(atob(encoded), (character) => character.charCodeAt(0));
}
