import { base64Of } from './base64';
import type { MeteredUsage } from './meeting-live-interpreter';

export const transcriptionModel = 'cohere/transcribe-2';

export type Heard = { text: string };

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
	chargeInterpretation: (token: string, meetingID: string, usage: MeteredUsage) => Promise<void>;
};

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
		async chargeInterpretation(token, meetingID, usage) {
			await refusedUnlessOK(await ask(token, `/api/v1/meetings/${encodeURIComponent(meetingID)}/interpretation-usage`, usage));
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
	return { text: answer.text.trim() };
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}
