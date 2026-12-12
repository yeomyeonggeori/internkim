import { error } from '@sveltejs/kit';
import type { SupabaseClient } from '@supabase/supabase-js';
import { defaultCreditUsageLimit } from '$lib/credit-policy';
import { costOfAnswer, creditsOfCost, streamCostReader } from './model-call-cost';

export type ModelCallPayer = { record: SupabaseClient; companyID: string; memberID: string | null };

export type ModelCallCharge = { payer: ModelCallPayer; dollarsPerCredit: number };

export type BackgroundWork = (work: Promise<unknown>) => void;

export async function refuseUnlessCreditsPay(payer: ModelCallPayer): Promise<void> {
	const { data: refusal, error: recordError } = await payer.record.rpc('company_member_credit_refusal', {
		target_company: payer.companyID,
		target_member: payer.memberID,
		default_usage_limit: defaultCreditUsageLimit
	});
	if (recordError) error(502, `the record could not say whether this call may start: ${recordError.message}`);
	if (refusal === 'not_a_member') error(403, 'that member is not one of this company');
	if (typeof refusal === 'string') error(402, refusal);
}

export async function chargedAnswer(
	upstream: Response,
	charge: ModelCallCharge,
	backgroundWork?: BackgroundWork
): Promise<Response> {
	const contentType = upstream.headers.get('content-type') ?? 'application/json';
	if (!upstream.ok || !upstream.body) {
		return new Response(upstream.body, { status: upstream.status, headers: { 'Content-Type': contentType } });
	}
	if (contentType.startsWith('text/event-stream')) return streamedAndCharged(upstream.body, charge, backgroundWork);

	const answer = await upstream.text();
	await charged(charge, costOfAnswer(parsedAnswerOf(answer)));
	return new Response(answer, { status: upstream.status, headers: { 'Content-Type': contentType } });
}

function streamedAndCharged(
	body: ReadableStream<Uint8Array>,
	charge: ModelCallCharge,
	backgroundWork?: BackgroundWork
): Response {
	const [toCaller, toMeter] = body.tee();
	const metered = costReadFrom(toMeter, charge.payer)
		.then((cost) => charged(charge, cost))
		.catch((failure: unknown) => reportChargeFailure(charge.payer, String(failure)));
	backgroundWork?.(metered);
	return new Response(toCaller, { headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' } });
}

async function costReadFrom(stream: ReadableStream<Uint8Array>, payer: ModelCallPayer): Promise<number | null> {
	const costReader = streamCostReader();
	const decoder = new TextDecoder();
	const reader = stream.getReader();
	try {
		for (let read = await reader.read(); !read.done; read = await reader.read()) {
			costReader.read(decoder.decode(read.value, { stream: true }));
		}
	} catch (failure) {
		console.warn(JSON.stringify({ event: 'model_gateway.stream_broken', ...namesOf(payer), reason: String(failure) }));
	}
	costReader.read(decoder.decode());
	return costReader.cost();
}

async function charged(charge: ModelCallCharge, cost: number | null): Promise<void> {
	if (cost === null) {
		console.error(JSON.stringify({ event: 'model_gateway.cost_missing', ...namesOf(charge.payer) }));
		return;
	}
	const { error: chargeError } = await charge.payer.record.rpc('company_credit_usage_charged', {
		target_company: charge.payer.companyID,
		target_member: charge.payer.memberID,
		used_credits: creditsOfCost(cost, charge.dollarsPerCredit)
	});
	if (chargeError) reportChargeFailure(charge.payer, chargeError.message, cost);
}

function reportChargeFailure(payer: ModelCallPayer, reason: string, cost?: number): void {
	console.error(JSON.stringify({ event: 'model_gateway.charge_failed', ...namesOf(payer), cost, reason }));
}

function namesOf(payer: ModelCallPayer): { companyID: string; memberID: string | null } {
	return { companyID: payer.companyID, memberID: payer.memberID };
}

function parsedAnswerOf(answer: string): unknown {
	try {
		return JSON.parse(answer);
	} catch (thrown) {
		if (thrown instanceof SyntaxError) return null;
		throw thrown;
	}
}
