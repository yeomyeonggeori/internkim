import { describe, expect, test } from 'bun:test';
import { isHttpError } from '@sveltejs/kit';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { GenerationCost } from '../../../src/lib/server/model-gateway/generation-cost';
import {
	chargedAnswer,
	modelCallAdmissionOf,
	refuseUnlessAdmitted,
	type ModelCallCharge,
	type ModelCallPayer
} from '../../../src/lib/server/model-gateway/model-call-charge';

type AskedOfTheRecord = { name: string; parameters: Record<string, unknown> };

function payerWhoseRecordRefuses(refusal: string | null, asked: AskedOfTheRecord[] = []): ModelCallPayer {
	const record = {
		rpc: async (name: string, parameters: Record<string, unknown>) => {
			asked.push({ name, parameters });
			return { data: name === 'company_model_call_admission' ? { memberID: 'member-1', refusal, rules: null } : null, error: null };
		}
	};
	return { record: record as unknown as SupabaseClient, companyID: 'company-1', memberID: 'member-1' };
}

async function refusalOf(payer: ModelCallPayer): Promise<{ status: number; message: string } | null> {
	try {
		refuseUnlessAdmitted(await modelCallAdmissionOf(payer.record, payer.companyID, { memberID: null, requesterEmail: 'sample@example.com' }));
		return null;
	} catch (thrown) {
		if (isHttpError(thrown)) return { status: thrown.status, message: thrown.body.message };
		throw thrown;
	}
}

function chargesOf(asked: AskedOfTheRecord[]): unknown[] {
	return asked.filter((call) => call.name === 'company_credit_usage_charged').map((call) => call.parameters.used_credits);
}

const noRecordedCost: GenerationCost = async () => null;

function chargeOf(payer: ModelCallPayer, costOfGeneration: GenerationCost = noRecordedCost): ModelCallCharge {
	return { payer, dollarsPerCredit: 1, costOfGeneration };
}

function recordedCost(cost: number, askedGenerations: string[]): GenerationCost {
	return async (generationID) => {
		askedGenerations.push(generationID);
		return cost;
	};
}

type OpenRouterStream = { response: Response; wasCancelled: () => boolean };

function eventStreamOf(chunks: string[], generationID?: string): OpenRouterStream {
	const encoder = new TextEncoder();
	let next = 0;
	let isCancelled = false;
	const body = new ReadableStream<Uint8Array>({
		pull(controller) {
			if (next === chunks.length) return controller.close();
			controller.enqueue(encoder.encode(chunks[next]));
			next += 1;
		},
		cancel() {
			isCancelled = true;
		}
	});
	const headers = { 'Content-Type': 'text/event-stream', ...(generationID ? { 'x-generation-id': generationID } : {}) };
	return { response: new Response(body, { headers }), wasCancelled: () => isCancelled };
}

function brokenStreamOf(generationID?: string): Response {
	const encoder = new TextEncoder();
	const broken = new ReadableStream<Uint8Array>({
		start(controller) {
			controller.enqueue(encoder.encode(streamedChat[0]));
			controller.error(new Error('the connection to OpenRouter dropped'));
		}
	});
	const headers = { 'Content-Type': 'text/event-stream', ...(generationID ? { 'x-generation-id': generationID } : {}) };
	return new Response(broken, { headers });
}

const streamedChat = [
	'data: {"choices":[{"delta":{"content":"one"}}]}\n\n',
	'data: {"choices":[{"delta":{"content":"two"}}]}\n\n',
	'data: {"choices":[],"usage":{"cost":2.5}}\n\n',
	'data: [DONE]\n\n'
];

describe('whether a model call may start', () => {
	test('a member under the limit of a company with credits starts', async () => {
		const asked: AskedOfTheRecord[] = [];
		expect(await refusalOf(payerWhoseRecordRefuses(null, asked))).toBeNull();
		expect(asked).toHaveLength(1);
		expect(asked[0].parameters).toMatchObject({ target_company: 'company-1', requester_email: 'sample@example.com' });
	});

	test('a company out of credits, or a member past the limit, is refused as unpaid', async () => {
		expect(await refusalOf(payerWhoseRecordRefuses('no_credits'))).toEqual({ status: 402, message: 'no_credits' });
		expect(await refusalOf(payerWhoseRecordRefuses('usage_limit'))).toEqual({ status: 402, message: 'usage_limit' });
	});

	test('a member of another company is refused as forbidden', async () => {
		expect((await refusalOf(payerWhoseRecordRefuses('not_a_member')))?.status).toBe(403);
	});
});

describe('what a finished model call is charged', () => {
	test('an answer given at once is charged its cost in credits before it is passed on', async () => {
		const asked: AskedOfTheRecord[] = [];
		const upstream = Response.json({ choices: [], usage: { cost: 2.5 } });

		const answered = await chargedAnswer(upstream, chargeOf(payerWhoseRecordRefuses(null, asked)));

		expect(await answered.text()).toBe(JSON.stringify({ choices: [], usage: { cost: 2.5 } }));
		expect(chargesOf(asked)).toEqual([3]);
	});

	test('an answer given at once reaches the caller without waiting for its charge, which is written in the background', async () => {
		const asked: AskedOfTheRecord[] = [];
		const background: Promise<unknown>[] = [];
		let releaseTheCharge: () => void = () => {};
		const payer = payerWhoseRecordRefuses(null, asked);
		const slowRecord = {
			rpc: async (name: string, parameters: Record<string, unknown>) => {
				await new Promise<void>((resolve) => {
					releaseTheCharge = resolve;
				});
				return payer.record.rpc(name, parameters);
			}
		};
		const upstream = Response.json({ choices: [], usage: { cost: 2.5 } });

		const answered = await chargedAnswer(upstream, chargeOf({ ...payer, record: slowRecord as unknown as SupabaseClient }), (work) => background.push(work));

		expect(await answered.text()).toBe(JSON.stringify({ choices: [], usage: { cost: 2.5 } }));
		expect(chargesOf(asked)).toEqual([]);
		releaseTheCharge();
		await Promise.all(background);
		expect(chargesOf(asked)).toEqual([3]);
	});

	test('a refusal from OpenRouter is passed on with its status and charged nothing', async () => {
		const asked: AskedOfTheRecord[] = [];
		const upstream = Response.json({ error: { message: 'no such model' } }, { status: 400 });

		const answered = await chargedAnswer(upstream, chargeOf(payerWhoseRecordRefuses(null, asked)));

		expect(answered.status).toBe(400);
		expect(chargesOf(asked)).toEqual([]);
	});

	test('a stream reaches the caller as streamed and is charged from its usage chunk in the background', async () => {
		const asked: AskedOfTheRecord[] = [];
		const askedGenerations: string[] = [];
		const background: Promise<unknown>[] = [];

		const answered = await chargedAnswer(
			eventStreamOf(streamedChat, 'gen-1').response,
			chargeOf(payerWhoseRecordRefuses(null, asked), recordedCost(9, askedGenerations)),
			(work) => background.push(work)
		);

		expect(answered.headers.get('content-type')).toBe('text/event-stream');
		expect(await answered.text()).toBe(streamedChat.join(''));
		await Promise.all(background);
		expect(chargesOf(asked)).toEqual([3]);
		expect(askedGenerations).toEqual([]);
	});

	test('a stream the caller hangs up on stops OpenRouter and is charged what OpenRouter recorded for the generation', async () => {
		const asked: AskedOfTheRecord[] = [];
		const askedGenerations: string[] = [];
		const background: Promise<unknown>[] = [];
		const openRouter = eventStreamOf(streamedChat, 'gen-1');

		const answered = await chargedAnswer(
			openRouter.response,
			chargeOf(payerWhoseRecordRefuses(null, asked), recordedCost(1.2, askedGenerations)),
			(work) => background.push(work)
		);
		const reader = answered.body?.getReader();
		await reader?.read();
		await reader?.cancel();

		await Promise.all(background);
		expect(openRouter.wasCancelled()).toBe(true);
		expect(askedGenerations).toEqual(['gen-1']);
		expect(chargesOf(asked)).toEqual([2]);
	});

	test('a stream that breaks before its usage chunk is charged what OpenRouter recorded for the generation', async () => {
		const asked: AskedOfTheRecord[] = [];
		const askedGenerations: string[] = [];
		const background: Promise<unknown>[] = [];

		const answered = await chargedAnswer(
			brokenStreamOf('gen-1'),
			chargeOf(payerWhoseRecordRefuses(null, asked), recordedCost(0.5, askedGenerations)),
			(work) => background.push(work)
		);
		await answered.text().catch(() => '');

		await Promise.all(background);
		expect(askedGenerations).toEqual(['gen-1']);
		expect(chargesOf(asked)).toEqual([1]);
	});

	test('a stream that breaks with no generation named, or none OpenRouter recorded, charges nothing it cannot read', async () => {
		const asked: AskedOfTheRecord[] = [];
		const background: Promise<unknown>[] = [];

		for (const upstream of [brokenStreamOf(), brokenStreamOf('gen-unrecorded')]) {
			const answered = await chargedAnswer(upstream, chargeOf(payerWhoseRecordRefuses(null, asked)), (work) => background.push(work));
			await answered.text().catch(() => '');
		}

		await Promise.all(background);
		expect(chargesOf(asked)).toEqual([]);
	});
});
