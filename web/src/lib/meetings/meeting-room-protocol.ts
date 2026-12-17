export const meetingRoomInterpretationModes = ['off', 'consecutive', 'simultaneous'] as const;

export type RoomExchangeRate = { base: string; quote: string; rate: number; asOf: string };

export type RoomSettings = {
	isTranscribing: boolean;
	mode: (typeof meetingRoomInterpretationModes)[number];
	languages: [string, string];
	tone: 'professional' | 'casual';
	exchangeRate: RoomExchangeRate | null;
};

export type RoomConversion = { original: string; converted: string };

export type RoomUtterance = {
	key: string;
	speakerLabel: string;
	language: string;
	spokenAt: string;
	text: string;
	translation: string;
	conversions: RoomConversion[];
	isFinal: boolean;
};

export type RoomSpeaker = { label: string };

export type HeardSegment = { sequence: number; spokenAt: string; seconds: number; voicePrint: number[]; wav: Uint8Array };

export type HeardSpeech = { sequence: number; pcm: Uint8Array };

export type HeardFrame = { kind: 'segment'; segment: HeardSegment } | { kind: 'speech'; speech: HeardSpeech };

export type InterpretedAudio = { utteranceKey: string; language: string; sampleRate: number; pcm: Uint8Array };

export const heardSpeechSampleRate = 16_000;

export type ToRoom =
	| { type: 'token'; token: string }
	| { type: 'settings'; settings: RoomSettings }
	| { type: 'silent'; sequence: number }
	| { type: 'skip' };

export type FromRoom =
	| { type: 'room'; settings: RoomSettings; areSettingsChosen: boolean; speakers: RoomSpeaker[]; utterances: RoomUtterance[] }
	| { type: 'settings'; settings: RoomSettings }
	| { type: 'speakers'; speakers: RoomSpeaker[] }
	| { type: 'utterance'; utterance: RoomUtterance }
	| { type: 'forgotten'; utteranceKey: string }
	| { type: 'interpreting'; isInterpreting: boolean }
	| { type: 'skipped' }
	| { type: 'refused'; reason: string };

export const defaultRoomSettings: RoomSettings = { isTranscribing: true, mode: 'consecutive', languages: ['ko', 'en'], tone: 'professional', exchangeRate: null };

type FramedHeader = Record<string, unknown>;

function framed(header: FramedHeader, ...bodies: Uint8Array[]): Uint8Array {
	const headerBytes = new TextEncoder().encode(JSON.stringify(header));
	const length = 4 + headerBytes.byteLength + bodies.reduce((sum, body) => sum + body.byteLength, 0);
	const frame = new Uint8Array(length);
	new DataView(frame.buffer).setUint32(0, headerBytes.byteLength);
	frame.set(headerBytes, 4);
	let offset = 4 + headerBytes.byteLength;
	for (const body of bodies) {
		frame.set(body, offset);
		offset += body.byteLength;
	}
	return frame;
}

function unframed(frame: Uint8Array): { header: FramedHeader; body: Uint8Array } | null {
	if (frame.byteLength < 4) return null;
	const headerLength = new DataView(frame.buffer, frame.byteOffset, frame.byteLength).getUint32(0);
	if (4 + headerLength > frame.byteLength) return null;
	const header = parsedRecordOf(new TextDecoder().decode(frame.subarray(4, 4 + headerLength)));
	return header === null ? null : { header, body: frame.subarray(4 + headerLength) };
}

export function segmentFrameOf(segment: HeardSegment): Uint8Array {
	const voicePrint = new Uint8Array(Float32Array.from(segment.voicePrint).buffer);
	const header = { kind: 'segment', sequence: segment.sequence, spokenAt: segment.spokenAt, seconds: segment.seconds, voicePrintLength: segment.voicePrint.length };
	return framed(header, voicePrint, segment.wav);
}

export function speechFrameOf(speech: HeardSpeech): Uint8Array {
	return framed({ kind: 'speech', sequence: speech.sequence }, speech.pcm);
}

export function heardFrameOf(frame: Uint8Array): HeardFrame | null {
	const parts = unframed(frame);
	if (parts === null) return null;
	if (parts.header.kind === 'speech') {
		const { sequence } = parts.header;
		return typeof sequence === 'number' ? { kind: 'speech', speech: { sequence, pcm: parts.body.slice() } } : null;
	}
	const segment = segmentOf(parts.header, parts.body);
	return segment === null ? null : { kind: 'segment', segment };
}

function segmentOf(header: FramedHeader, body: Uint8Array): HeardSegment | null {
	const { sequence, spokenAt, seconds, voicePrintLength } = header;
	if (typeof sequence !== 'number' || typeof spokenAt !== 'string' || typeof seconds !== 'number') return null;
	if (typeof voicePrintLength !== 'number' || voicePrintLength * 4 > body.byteLength) return null;
	const voicePrintBytes = body.slice(0, voicePrintLength * 4);
	return { sequence, spokenAt, seconds, voicePrint: Array.from(new Float32Array(voicePrintBytes.buffer)), wav: body.slice(voicePrintLength * 4) };
}

export function interpretedAudioFrameOf(audio: InterpretedAudio): Uint8Array {
	return framed({ utteranceKey: audio.utteranceKey, language: audio.language, sampleRate: audio.sampleRate }, audio.pcm);
}

export function interpretedAudioOfFrame(frame: Uint8Array): InterpretedAudio | null {
	const parts = unframed(frame);
	if (parts === null) return null;
	const { utteranceKey, language, sampleRate } = parts.header;
	if (typeof utteranceKey !== 'string' || typeof language !== 'string' || typeof sampleRate !== 'number') return null;
	return { utteranceKey, language, sampleRate, pcm: parts.body.slice() };
}

export function toRoomOf(text: string): ToRoom | null {
	const message = parsedRecordOf(text);
	if (message === null) return null;
	if (message.type === 'token' && typeof message.token === 'string') return { type: 'token', token: message.token };
	if (message.type === 'settings') {
		const settings = roomSettingsOf(message.settings);
		return settings === null ? null : { type: 'settings', settings };
	}
	if (message.type === 'silent' && typeof message.sequence === 'number') return { type: 'silent', sequence: message.sequence };
	if (message.type === 'skip') return { type: 'skip' };
	return null;
}

export function roomSettingsOf(value: unknown): RoomSettings | null {
	if (!isRecord(value)) return null;
	const { isTranscribing, mode, languages, tone, exchangeRate } = value;
	if (!meetingRoomInterpretationModes.some((known) => known === mode)) return null;
	if (!Array.isArray(languages) || languages.length !== 2 || !languages.every(isLanguageCode)) return null;
	if (tone !== 'professional' && tone !== 'casual') return null;
	const rate = exchangeRate === null ? null : roomExchangeRateOf(exchangeRate);
	if (exchangeRate !== null && rate === null) return null;
	const knownMode = meetingRoomInterpretationModes.find((known) => known === mode) ?? 'consecutive';
	return {
		isTranscribing: isTranscribing !== false,
		mode: knownMode,
		languages: [languages[0], languages[1]],
		tone,
		exchangeRate: rate
	};
}

function roomExchangeRateOf(value: unknown): RoomExchangeRate | null {
	if (!isRecord(value)) return null;
	const { base, quote, rate, asOf } = value;
	if (!isCurrencyCode(base) || !isCurrencyCode(quote) || typeof asOf !== 'string') return null;
	if (typeof rate !== 'number' || !Number.isFinite(rate) || rate <= 0) return null;
	return { base, quote, rate, asOf };
}

function isLanguageCode(value: unknown): value is string {
	return typeof value === 'string' && /^[a-z]{2,3}$/.test(value);
}

function isCurrencyCode(value: unknown): value is string {
	return typeof value === 'string' && /^[A-Z]{3}$/.test(value);
}

function parsedRecordOf(text: string): Record<string, unknown> | null {
	try {
		const parsed: unknown = JSON.parse(text);
		return isRecord(parsed) ? parsed : null;
	} catch (thrown) {
		if (thrown instanceof SyntaxError) return null;
		throw thrown;
	}
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}
