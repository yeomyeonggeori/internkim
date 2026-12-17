import { error, type RequestEvent } from '@sveltejs/kit';
import { z } from 'zod';
import { interpretationLanguages, interpretationTones, languageNameOf, type InterpretationTone } from '$lib/interpretation/interpretation';
import { modelRoutes, paidModelCallAnswered, type AskedModelCall } from '../model-gateway/model-call';
import { answeredInDialect } from '../model-gateway/model-call-refusal';
import { primaryModel } from '../model-gateway/primary-model';
import { streamedContentReader } from '../model-gateway/streamed-content';
import { moneyMarkInstruction, sentenceWithMoneyRendered } from './money-marks';

const currencyCodeSchema = z.string().regex(/^[A-Z]{3}$/);

export const translationRequestSchema = z
	.object({
		text: z.string().trim().min(1).max(4_000),
		from: z.enum(interpretationLanguages),
		to: z.enum(interpretationLanguages),
		tone: z.enum(interpretationTones).default('professional'),
		exchangeRate: z.object({ base: currencyCodeSchema, quote: currencyCodeSchema, rate: z.number().positive() }).strict().nullable().default(null),
		earlier: z.array(z.string().max(2_000)).max(8).default([])
	})
	.strict();

export type TranslationRequest = z.infer<typeof translationRequestSchema>;

type TranslationEvent = Pick<RequestEvent, 'request' | 'platform'>;

const registerOfTone: Record<InterpretationTone, string> = {
	professional: 'a polite, professional register',
	casual: 'a relaxed, everyday register'
};

export function translationAnswered(event: TranslationEvent): Promise<Response> {
	return answeredInDialect('openai', async () => {
		const asked = await translationRequestOf(event.request);
		const answer = await paidModelCallAnswered(event.request, event.platform, modelRoutes.chatCompletions, translationCallOf(asked));
		if (!answer.ok || !answer.body) return answer;
		return new Response(translatedSentencesOf(answer.body, asked), {
			headers: { 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-cache' }
		});
	});
}

async function translationRequestOf(request: Request): Promise<TranslationRequest> {
	const asked = translationRequestSchema.safeParse(await request.json().catch(() => null));
	if (!asked.success) error(400, 'a translation names its text, the language it is in and the language it goes to');
	return asked.data;
}

function translationCallOf(asked: TranslationRequest): AskedModelCall {
	return {
		model: primaryModel,
		stream: true,
		messages: [
			{ role: 'system', content: interpreterInstructionsOf(asked) },
			{ role: 'user', content: asked.text }
		]
	};
}

function interpreterInstructionsOf(asked: TranslationRequest): string {
	const from = languageNameOf(asked.from, 'en');
	const to = languageNameOf(asked.to, 'en');
	const instructions = [
		`You are the interpreter in a live conversation. Translate what the speaker just said from ${from} into ${to}, in ${registerOfTone[asked.tone]}.`,
		'Keep the speaker\'s meaning and person: what they say in the first person stays in the first person. Do not answer, summarize, explain or add anything.',
		'Write each sentence on its own line, and write nothing but the translation.',
		moneyMarkInstruction,
		'If there is nothing to translate, such as a cough or a filler sound, write nothing.'
	];
	if (asked.earlier.length === 0) return instructions.join('\n');
	return [...instructions, '', 'What was said just before, for context only:', ...asked.earlier.map((line) => `- ${line}`)].join('\n');
}

function translatedSentencesOf(body: ReadableStream<Uint8Array>, asked: TranslationRequest): ReadableStream<Uint8Array> {
	const reader = streamedContentReader();
	const decoder = new TextDecoder();
	const encoder = new TextEncoder();
	let unfinishedSentence = '';

	function sentencesEndingIn(content: string, isLast: boolean): Uint8Array {
		const lines = (unfinishedSentence + content).split('\n');
		unfinishedSentence = isLast ? '' : (lines.pop() ?? '');
		const sentences = lines
			.map((line) => line.trim())
			.filter((line) => line !== '')
			.map((line) => JSON.stringify(sentenceWithMoneyRendered(line, asked.to, asked.exchangeRate)) + '\n');
		return encoder.encode(sentences.join(''));
	}

	return body.pipeThrough(
		new TransformStream<Uint8Array, Uint8Array>({
			transform(chunk, controller) {
				controller.enqueue(sentencesEndingIn(reader.read(decoder.decode(chunk, { stream: true })), false));
			},
			flush(controller) {
				controller.enqueue(sentencesEndingIn(reader.read(decoder.decode()) + reader.end(), true));
			}
		})
	);
}
