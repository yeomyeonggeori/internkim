import { error, type RequestEvent } from '@sveltejs/kit';
import { z } from 'zod';
import { interpretationLanguages, interpretationTones, languageNameOf, type InterpretationTone } from '$lib/interpretation/interpretation';
import { modelRoutes, paidModelCallAnswered, type AskedModelCall } from '../model-gateway/model-call';
import { answeredInDialect } from '../model-gateway/model-call-refusal';
import { primaryModel } from '../model-gateway/primary-model';
import { streamedContentReader } from '../model-gateway/streamed-content';
import { moneyMarkInstruction, sentenceWithMoneyRendered } from './money-marks';

const currencyCodeSchema = z.string().regex(/^[A-Z]{3}$/);

const languageSchema = z.enum(interpretationLanguages);

export const translationRequestSchema = z
	.object({
		text: z.string().trim().min(1).max(4_000),
		from: languageSchema.optional(),
		to: languageSchema.optional(),
		between: z.tuple([languageSchema, languageSchema]).optional(),
		tone: z.enum(interpretationTones).default('professional'),
		exchangeRate: z.object({ base: currencyCodeSchema, quote: currencyCodeSchema, rate: z.number().positive() }).strict().nullable().default(null),
		earlier: z.array(z.string().max(2_000)).max(8).default([])
	})
	.strict()
	.refine((asked) => (asked.to === undefined) !== (asked.between === undefined), 'a translation names either the language it goes to or the two it goes between');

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
	if (!asked.success) error(400, 'a translation names its text and either the language it goes to or the two it goes between');
	return asked.data;
}

function translationCallOf(asked: TranslationRequest): AskedModelCall {
	return {
		model: primaryModel,
		stream: true,
		reasoning: { effort: 'minimal' },
		messages: [
			{ role: 'system', content: interpreterInstructionsOf(asked) },
			{ role: 'user', content: asked.text }
		]
	};
}

function directionOf(asked: TranslationRequest): string {
	if (asked.between) {
		const [first, second] = asked.between;
		const [firstName, secondName] = asked.between.map((language) => languageNameOf(language, 'en'));
		return [
			`If what the speaker just said is in ${firstName}, translate it into ${secondName}. If it is in ${secondName}, translate it into ${firstName}.`,
			`Begin your answer with a line holding only the code of the language you translate into (${first} or ${second}), then the translation.`
		].join('\n');
	}
	const into = languageNameOf(asked.to ?? 'en', 'en');
	return asked.from ? `Translate what the speaker just said from ${languageNameOf(asked.from, 'en')} into ${into}.` : `Translate what the speaker just said into ${into}.`;
}

function interpreterInstructionsOf(asked: TranslationRequest): string {
	const instructions = [
		`You are the interpreter in a live conversation, speaking in ${registerOfTone[asked.tone]}.`,
		directionOf(asked),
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
	let into: string | null = asked.to ?? null;

	function answerLineOf(line: string): string {
		if (into !== null) return JSON.stringify(sentenceWithMoneyRendered(line, into, asked.exchangeRate));
		const named = namedLanguageOf(line, asked.between);
		into = named ?? otherLanguageOf(asked.from, asked.between);
		const intoLine = JSON.stringify({ into });
		return named !== null ? intoLine : `${intoLine}\n${answerLineOf(line)}`;
	}

	function sentencesEndingIn(content: string, isLast: boolean): Uint8Array {
		const lines = (unfinishedSentence + content).split('\n');
		unfinishedSentence = isLast ? '' : (lines.pop() ?? '');
		const answered = lines
			.map((line) => line.trim())
			.filter((line) => line !== '')
			.map((line) => answerLineOf(line) + '\n');
		return encoder.encode(answered.join(''));
	}

	return body.pipeThrough(
		new TransformStream<Uint8Array, Uint8Array>({
			start(controller) {
				if (into !== null) controller.enqueue(encoder.encode(JSON.stringify({ into }) + '\n'));
			},
			transform(chunk, controller) {
				controller.enqueue(sentencesEndingIn(reader.read(decoder.decode(chunk, { stream: true })), false));
			},
			flush(controller) {
				controller.enqueue(sentencesEndingIn(reader.read(decoder.decode()) + reader.end(), true));
			}
		})
	);
}

function namedLanguageOf(line: string, between: TranslationRequest['between']): string | null {
	const named = /^\W*([a-z]{2,3})\W*$/.exec(line.trim().toLowerCase())?.[1];
	return between?.find((language) => language === named) ?? null;
}

function otherLanguageOf(heard: string | undefined, between: TranslationRequest['between']): string {
	const [first, second] = between ?? ['en', 'en'];
	return heard === first ? second : first;
}
