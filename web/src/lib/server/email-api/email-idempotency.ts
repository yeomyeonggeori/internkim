import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { digestOf } from '$lib/server/public-api/asset-address';
import { ResendRefusal } from './resend-refusal';

export type EmailAnswer = Record<string, unknown>;

const idempotencyHeader = 'Idempotency-Key';
const longestKey = 256;

const claimSchema = z.array(
	z.object({ held_digest: z.string(), held_response: z.record(z.string(), z.unknown()).nullable(), is_claimed: z.boolean() })
);

type Claim = z.infer<typeof claimSchema>[number];

export function idempotencyKeyOf(request: Request): string | null {
	const key = request.headers.get(idempotencyHeader);
	if (key === null) return null;
	if (key.length < 1 || key.length > longestKey) {
		throw new ResendRefusal(400, 'invalid_idempotency_key', `Idempotency keys, if present, must have between 1 and ${longestKey} characters.`);
	}
	return key;
}

export async function answeredOnce(
	caller: SupabaseClient,
	key: string | null,
	body: unknown,
	answering: () => Promise<EmailAnswer>
): Promise<EmailAnswer> {
	if (key === null) return answering();
	const digest = await digestOf(new TextEncoder().encode(JSON.stringify(body)));
	const claim = await claimed(caller, key, digest);
	if (!claim.is_claimed) return replayed(claim, digest);
	const answer = await answering().catch(async (failure: unknown) => {
		await released(caller, key);
		throw failure;
	});
	await kept(caller, key, answer);
	return answer;
}

async function claimed(caller: SupabaseClient, key: string, digest: string): Promise<Claim> {
	const answer = await caller.rpc('email_idempotency_claim', { claimed_key: key, claimed_digest: digest });
	if (answer.error) throw new Error(`email_idempotency_claim failed: ${answer.error.message}`);
	const [claim] = claimSchema.parse(answer.data);
	if (!claim) throw new Error('email_idempotency_claim answered no row');
	return claim;
}

function replayed(claim: Claim, digest: string): EmailAnswer {
	if (claim.held_digest !== digest) {
		throw new ResendRefusal(409, 'invalid_idempotent_request', 'Same idempotency key used with a different request payload. Change your idempotency key or payload.');
	}
	if (!claim.held_response) {
		throw new ResendRefusal(409, 'concurrent_idempotent_requests', 'Same idempotency key used while original request is still in progress. Try the request again later.');
	}
	return claim.held_response;
}

async function kept(caller: SupabaseClient, key: string, answer: EmailAnswer): Promise<void> {
	const written = await caller.from('email_idempotency_key').update({ response: answer }).eq('key', key);
	if (written.error) throw new Error(`the idempotency key kept no response: ${written.error.message}`);
}

async function released(caller: SupabaseClient, key: string): Promise<void> {
	const removed = await caller.from('email_idempotency_key').delete().eq('key', key);
	if (removed.error) throw new Error(`the idempotency key was not released: ${removed.error.message}`);
}
