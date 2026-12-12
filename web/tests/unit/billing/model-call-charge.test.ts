import { describe, expect, test } from 'bun:test';
import { isHttpError } from '@sveltejs/kit';
import type { SupabaseClient } from '@supabase/supabase-js';
import { chargedAnswer, refuseUnlessCreditsPay, type ModelCallPayer } from '../../../src/lib/server/model-gateway/model-call-charge';

type AskedOfTheRecord = { name: string; parameters: Record<string, unknown> };

function payerWhoseRecordRefuses(refusal: string | null, asked: AskedOfTheRecord[] = []): ModelCallPayer {
	const record = {
		rpc: async (name: string, parameters: Record<string, unknown>) => {
			asked.push({ name, parameters });
			return { data: name === 'company_member_credit_refusal' ? refusal : null, error: null };
		}
	};
	return { record: record as unknown as SupabaseClient, companyID: 'company-1', memberID: 'member-1' };
}

async function refusalOf(payer: ModelCallPayer): Promise<{ status: number; message: string } | null> {
	try {
		await refuseUnlessCreditsPay(payer);
		return null;
	} catch (thrown) {
		if (isHttpError(thrown)) return { status: thrown.status, message: thrown.body.message };
		throw thrown;
	}
}

function chargesOf(asked: AskedOfTheRecord[]): unknown[] {
	return asked.filter((call) => call.name === 'company_credit_usage_charged').map((call) => call.parameters.used_credits);
}

function eventStreamOf(chunks: string[]): Response {
	const encoder = new TextEncoder();
	let next = 0;
	const body = new ReadableStream<Uint8Array>({
		pull(controller) {
			if (next === chunks.length) return controller.close();
			controller.enqueue(encoder.encode(chunks[next]));
			next += 1;
		}
	});
	return new Response(body, { headers: { 'Content-Type': 'text/event-stream' } });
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
		expect(asked[0].parameters).toMatchObject({ target_company: 'company-1', target_member: 'member-1' });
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

		const answered = await chargedAnswer(upstream, { payer: payerWhoseRecordRefuses(null, asked), dollarsPerCredit: 1 });

		expect(await answered.text()).toBe(JSON.stringify({ choices: [], usage: { cost: 2.5 } }));
		expect(chargesOf(asked)).toEqual([3]);
	});

	test('a refusal from OpenRouter is passed on with its status and charged nothing', async () => {
		const asked: AskedOfTheRecord[] = [];
		const upstream = Response.json({ error: { message: 'no such model' } }, { status: 400 });

		const answered = await chargedAnswer(upstream, { payer: payerWhoseRecordRefuses(null, asked), dollarsPerCredit: 1 });

		expect(answered.status).toBe(400);
		expect(chargesOf(asked)).toEqual([]);
	});

	test('a stream reaches the caller as streamed and is charged from its usage chunk in the background', async () => {
		const asked: AskedOfTheRecord[] = [];
		const background: Promise<unknown>[] = [];

		const answered = await chargedAnswer(
			eventStreamOf(streamedChat),
			{ payer: payerWhoseRecordRefuses(null, asked), dollarsPerCredit: 1 },
			(work) => background.push(work)
		);

		expect(answered.headers.get('content-type')).toBe('text/event-stream');
		expect(await answered.text()).toBe(streamedChat.join(''));
		await Promise.all(background);
		expect(chargesOf(asked)).toEqual([3]);
	});

	test('a stream the caller abandons is still read to its usage chunk and charged', async () => {
		const asked: AskedOfTheRecord[] = [];
		const background: Promise<unknown>[] = [];

		const answered = await chargedAnswer(
			eventStreamOf(streamedChat),
			{ payer: payerWhoseRecordRefuses(null, asked), dollarsPerCredit: 1 },
			(work) => background.push(work)
		);
		const reader = answered.body?.getReader();
		await reader?.read();
		await reader?.cancel();

		await Promise.all(background);
		expect(chargesOf(asked)).toEqual([3]);
	});

	test('a stream that breaks before its usage chunk charges nothing it cannot read', async () => {
		const asked: AskedOfTheRecord[] = [];
		const background: Promise<unknown>[] = [];
		const encoder = new TextEncoder();
		const broken = new ReadableStream<Uint8Array>({
			start(controller) {
				controller.enqueue(encoder.encode(streamedChat[0]));
				controller.error(new Error('the connection to OpenRouter dropped'));
			}
		});

		const answered = await chargedAnswer(
			new Response(broken, { headers: { 'Content-Type': 'text/event-stream' } }),
			{ payer: payerWhoseRecordRefuses(null, asked), dollarsPerCredit: 1 },
			(work) => background.push(work)
		);
		await answered.text().catch(() => '');

		await Promise.all(background);
		expect(chargesOf(asked)).toEqual([]);
	});
});
