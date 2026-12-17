export function wavOf(samples: Float32Array, sampleRate: number): Uint8Array {
	const bytes = new Uint8Array(44 + samples.length * 2);
	const view = new DataView(bytes.buffer);
	writeText(view, 0, 'RIFF');
	view.setUint32(4, 36 + samples.length * 2, true);
	writeText(view, 8, 'WAVE');
	writeText(view, 12, 'fmt ');
	view.setUint32(16, 16, true);
	view.setUint16(20, 1, true);
	view.setUint16(22, 1, true);
	view.setUint32(24, sampleRate, true);
	view.setUint32(28, sampleRate * 2, true);
	view.setUint16(32, 2, true);
	view.setUint16(34, 16, true);
	writeText(view, 36, 'data');
	view.setUint32(40, samples.length * 2, true);
	samples.forEach((sample, index) => view.setInt16(44 + index * 2, Math.round(Math.max(-1, Math.min(1, sample)) * 32_767), true));
	return bytes;
}

function writeText(view: DataView, offset: number, text: string): void {
	for (let index = 0; index < text.length; index++) view.setUint8(offset + index, text.charCodeAt(index));
}
