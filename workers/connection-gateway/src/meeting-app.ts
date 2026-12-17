import { base64Of } from './base64';
import type { RoomConversion } from '../../../web/src/lib/meetings/meeting-room-protocol';

export const transcriptionModel = 'microsoft/mai-transcribe-2.5';
export const speechModel = 'google/gemini-3.8-flash-lite-tts';
export const speechVoice = 'Kore';

export type Heard = { text: string; language: string | null };

export type TranslationAsked = {
	text: string;
	from?: string;
	between: [string, string];
	tone: 'professional' | 'casual';
	exchangeRate: { base: string; quote: string; rate: number } | null;
	earlier: string[];
};

export type TranslatedSentence = { sentence: string; conversions: RoomConversion[] };

export type Translated = { into: string } | TranslatedSentence;

export type Speech = { pcm: Uint8Array; sampleRate: number };

export class AppRefused extends Error {
	constructor(
		readonly status: number,
		reason: string
	) {
		super(reason);
		this.name = 'AppRefused';
	}
}

export type MeetingApp = {
	admits: (token: string, meetingID: string) => Promise<number>;
	transcribe: (token: string, wav: Uint8Array) => Promise<Heard>;
	translate: (token: string, asked: TranslationAsked, hear: (translated: Translated) => void) => Promise<void>;
	speak: (token: string, text: string) => Promise<Speech>;
};

const pcmSampleRate = /rate=(\d+)/;

export function meetingAppAt(appURL: string): MeetingApp {
	const origin = appURL.replace(/\/+$/, '');
	const ask = (token: string, path: string, body: unknown) =>
		fetch(origin + path, {
			method: 'POST',
			headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
			body: JSON.stringify(body)
		});

	return {
		async admits(token, meetingID) {
			const answer = await fetch(`${origin}/api/v1/meetings/${encodeURIComponent(meetingID)}`, { headers: { Authorization: `Bearer ${token}` } });
			await answer.body?.cancel();
			return answer.status;
		},
		async transcribe(token, wav) {
			const answer = await refusedUnlessOK(
				await ask(token, '/api/v1/audio/transcriptions', {
					model: transcriptionModel,
					input_audio: { data: base64Of(wav), format: 'wav' },
					response_format: 'verbose_json'
				})
			);
			return heardOf(await answer.json());
		},
		async translate(token, asked, hear) {
			const answer = await refusedUnlessOK(await ask(token, '/api/v1/translations', asked));
			await readLines(answer, (line) => {
				const translated = translatedOf(line);
				if (translated) hear(translated);
			});
		},
		async speak(token, text) {
			const answer = await refusedUnlessOK(
				await ask(token, '/api/v1/audio/speech', { model: speechModel, input: text, voice: speechVoice, response_format: 'pcm' })
			);
			const sampleRate = Number(pcmSampleRate.exec(answer.headers.get('content-type') ?? '')?.[1] ?? 24_000);
			return { pcm: new Uint8Array(await answer.arrayBuffer()), sampleRate };
		}
	};
}

async function refusedUnlessOK(answer: Response): Promise<Response> {
	if (answer.ok) return answer;
	throw new AppRefused(answer.status, reasonOf(await answer.text().catch(() => '')) || `the app answered ${answer.status}`);
}

function reasonOf(body: string): string {
	try {
		const parsed: unknown = JSON.parse(body);
		if (!isRecord(parsed)) return body;
		const inner = isRecord(parsed.error) ? parsed.error.message : parsed.message;
		return typeof inner === 'string' ? inner : body;
	} catch (thrown) {
		if (thrown instanceof SyntaxError) return body;
		throw thrown;
	}
}

function heardOf(answer: unknown): Heard {
	if (!isRecord(answer) || typeof answer.text !== 'string') throw new AppRefused(502, 'the transcription carried no text');
	return { text: answer.text.trim(), language: typeof answer.language === 'string' ? answer.language : null };
}

function translatedOf(line: string): Translated | null {
	const parsed: unknown = JSON.parse(line);
	if (isRecord(parsed) && typeof parsed.into === 'string') return { into: parsed.into };
	if (!isRecord(parsed) || typeof parsed.sentence !== 'string' || !Array.isArray(parsed.conversions)) return null;
	const conversions = parsed.conversions.flatMap((conversion: unknown) =>
		isRecord(conversion) && typeof conversion.original === 'string' && typeof conversion.converted === 'string'
			? [{ original: conversion.original, converted: conversion.converted }]
			: []
	);
	return { sentence: parsed.sentence, conversions };
}

async function readLines(answer: Response, hear: (line: string) => void): Promise<void> {
	if (!answer.body) return;
	const decoder = new TextDecoder();
	let unfinished = '';
	for await (const chunk of answer.body) {
		const lines = (unfinished + decoder.decode(chunk, { stream: true })).split('\n');
		unfinished = lines.pop() ?? '';
		lines.filter((line) => line.trim() !== '').forEach(hear);
	}
	if (unfinished.trim() !== '') hear(unfinished);
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}
