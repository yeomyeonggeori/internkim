import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { webhookPostCapability, type WebhookPost } from '$lib/messenger/webhook-capabilities';
import { callCompany, type CompanyAnswer, type CompanyCallEnvironment, type CompanyCallTransport } from '$lib/server/public-api/company-call';
import { webhookAddressHashOf } from './address';
import { bodyWithin } from './body-within';
import { postedTextIn } from './posted-text';

export const largestWebhookBodyBytes = 64 * 1024;
export const webhookPostsAMinute = 60;

const secondsTheCompanyHasToAnswer = 20;
const secondsBeforeTryingAnAbsentCompanyAgain = 30;

export type WebhookAnswer = { status: number; body: string; retryAfterSecond?: number };

export type WebhookPlace = { environment: CompanyCallEnvironment; record: SupabaseClient; transport?: CompanyCallTransport };

const takenSchema = z.object({
	webhook_id: z.string(),
	company_id: z.string(),
	channel_id: z.string(),
	name: z.string(),
	retry_after_second: z.number().nullable()
});

type TakenPost = z.infer<typeof takenSchema>;

const channelAnswerSchema = z.union([
	z.object({ messageID: z.string().min(1) }),
	z.object({ refusal: z.enum(['archived', 'refused']) })
]);

const posted: WebhookAnswer = { status: 200, body: 'ok' };
const noService: WebhookAnswer = { status: 404, body: 'no_service' };
const tooLarge: WebhookAnswer = { status: 413, body: 'payload_too_large' };
const companyAway: WebhookAnswer = {
	status: 503,
	body: 'company_computer_unavailable',
	retryAfterSecond: secondsBeforeTryingAnAbsentCompanyAgain
};
const answerOfRefusal: Record<'archived' | 'refused', WebhookAnswer> = {
	archived: { status: 410, body: 'channel_is_archived' },
	refused: { status: 403, body: 'action_prohibited' }
};

export async function postTakenFromOutside(place: WebhookPlace, secret: string, request: Request): Promise<WebhookAnswer> {
	const addressHash = await webhookAddressHashOf(secret);
	if (!addressHash) return noService;
	const body = await bodyWithin(request, largestWebhookBodyBytes);
	if (body === undefined) return tooLarge;
	const written = postedTextIn(body);
	if ('refusal' in written) return { status: 400, body: written.refusal };

	const webhook = await webhookAt(place.record, addressHash);
	if (!webhook) return noService;
	if (webhook.retry_after_second !== null) {
		return { status: 429, body: 'rate_limited', retryAfterSecond: webhook.retry_after_second };
	}
	return answerOfTheChannel(webhook, await carriedToTheCompany(place, webhook, written.text));
}

async function webhookAt(record: SupabaseClient, addressHash: string): Promise<TakenPost | undefined> {
	const { data, error } = await record.rpc('channel_webhook_take_post', {
		target_address_hash: addressHash,
		posts_a_minute: webhookPostsAMinute
	});
	if (error) throw new Error(`channel webhook: ${error.message}`);
	return z.array(takenSchema).parse(data)[0];
}

async function carriedToTheCompany(place: WebhookPlace, webhook: TakenPost, message: string): Promise<CompanyAnswer> {
	const post: WebhookPost = {
		channelID: webhook.channel_id,
		webhookName: webhook.name,
		message,
		sendID: crypto.randomUUID(),
		sentAtSeconds: Math.floor(Date.now() / 1000)
	};
	try {
		return await callCompany(place.environment, webhook.company_id, webhookPostCapability, post, {
			timeoutSecond: secondsTheCompanyHasToAnswer,
			transport: place.transport
		});
	} catch (failure) {
		return { status: 503, body: failure instanceof Error ? failure.message : String(failure) };
	}
}

function answerOfTheChannel(webhook: TakenPost, answer: CompanyAnswer): WebhookAnswer {
	const answered = answer.status === 200 ? channelAnswerSchema.safeParse(answer.body) : undefined;
	if (!answered?.success) {
		console.warn('channel_webhook.not_carried', { webhookID: webhook.webhook_id, companyID: webhook.company_id, status: answer.status });
		return companyAway;
	}
	return 'refusal' in answered.data ? answerOfRefusal[answered.data.refusal] : posted;
}
