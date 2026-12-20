import { error } from '@sveltejs/kit';
import { z } from 'zod';
import type { SupabaseClient } from '@supabase/supabase-js';
import { defaultCreditUsageLimit } from '$lib/credit-policy';
import type { GenerationCost } from './generation-cost';
import { costOfAnswer, creditsOfCost, streamCostReader } from './model-call-cost';

const generationIDHeader = 'x-generation-id';

export type ModelCallPayer = { record: SupabaseClient; companyID: string; memberID: string | null };

export type ModelCallCharge = { payer: ModelCallPayer; dollarsPerCredit: number; costOfGeneration: GenerationCost };

export type BackgroundWork = (work: Promise<unknown>) => void;

export type ModelCallAsker = { memberID: string | null; requesterEmail: string };

export type ModelCallAdmission = { memberID: string | null; refusal: string | null; companyRules: Record<string, unknown> | null };

const admissionSchema = z.object({
	memberID: z.string().nullable(),
	refusal: z.string().nullable(),
	rules: z.record(z.string(), z.unknown()).nullable()
});

export async function modelCallAdmissionOf(record: SupabaseClient, companyID: string, asker: ModelCallAsker): Promise<ModelCallAdmission> {
	const { data, error: recordError } = await record.rpc('company_model_call_admission', {
		target_company: companyID,
		target_member: asker.memberID,
		requester_email: asker.requesterEmail,
		default_usage_limit: defaultCreditUsageLimit
	});
	if (recordError) error(502, `the record could not say whether this call may start: ${recordError.message}`);
	const admission = admissionSchema.safeParse(data);
	if (!admission.success) error(502, 'the record answered whether this call may start in a shape the gateway does not read');
	return { memberID: admission.data.memberID, refusal: admission.data.refusal, companyRules: admission.data.rules };
}

export function refuseUnlessAdmitted(admission: ModelCallAdmission): void {
	if (admission.refusal === 'not_a_member') error(403, 'that member is not one of this company');
	if (admission.refusal !== null) error(402, admission.refusal);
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
	const generationID = upstream.headers.get(generationIDHeader);
	if (contentType.startsWith('text/event-stream')) return streamedAndCharged(upstream.body, generationID, charge, backgroundWork);

	const answer = await upstream.text();
	const charging = charged(charge, costOfAnswer(parsedAnswerOf(answer)), generationID);
	if (backgroundWork) backgroundWork(charging.catch((failure: unknown) => reportChargeFailure(charge.payer, String(failure))));
	else await charging;
	return new Response(answer, { status: upstream.status, headers: { 'Content-Type': contentType } });
}

function streamedAndCharged(
	body: ReadableStream<Uint8Array>,
	generationID: string | null,
	charge: ModelCallCharge,
	backgroundWork?: BackgroundWork
): Response {
	const meteredStream = streamMeteredFor(body, charge.payer);
	const metered = meteredStream.ended
		.then((streamedCost) => streamedCost ?? costRecordedFor(generationID, charge))
		.then((cost) => charged(charge, cost, generationID))
		.catch((failure: unknown) => reportChargeFailure(charge.payer, String(failure)));
	backgroundWork?.(metered);
	return new Response(meteredStream.toCaller, { headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' } });
}

type MeteredStream = { toCaller: ReadableStream<Uint8Array>; ended: Promise<number | null> };

function streamMeteredFor(body: ReadableStream<Uint8Array>, payer: ModelCallPayer): MeteredStream {
	const costReader = streamCostReader();
	const decoder = new TextDecoder();
	const source = body.getReader();
	let endWithCost: (cost: number | null) => void = () => {};
	const ended = new Promise<number | null>((resolve) => {
		endWithCost = resolve;
	});
	const toCaller = new ReadableStream<Uint8Array>({
		async pull(controller) {
			try {
				const read = await source.read();
				if (read.done) {
					controller.close();
					costReader.read(decoder.decode());
					endWithCost(costReader.cost());
					return;
				}
				costReader.read(decoder.decode(read.value, { stream: true }));
				controller.enqueue(read.value);
			} catch (failure) {
				console.warn(JSON.stringify({ event: 'model_gateway.stream_broken', ...namesOf(payer), reason: String(failure) }));
				controller.error(failure);
				endWithCost(null);
			}
		},
		async cancel(reason) {
			endWithCost(null);
			await source.cancel(reason);
		}
	});
	return { toCaller, ended };
}

function costRecordedFor(generationID: string | null, charge: ModelCallCharge): Promise<number | null> {
	if (generationID === null) return Promise.resolve(null);
	return charge.costOfGeneration(generationID);
}

async function charged(charge: ModelCallCharge, cost: number | null, generationID: string | null): Promise<void> {
	if (cost === null) {
		console.error(JSON.stringify({ event: 'model_gateway.cost_missing', ...namesOf(charge.payer), generationID }));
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
