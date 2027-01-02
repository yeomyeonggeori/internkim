import { z } from 'zod';
import { invokeTool, memberAccessToken, ToolRefused } from '$lib/public-api-call';
import type { ChannelWebhook } from '$lib/server/public-api/catalog/channel-webhook';

export type { ChannelWebhook };

const givenAddressSchema = z.object({ address: z.string().min(1) });
const refusalSchema = z.object({ error: z.string().optional(), message: z.string().optional(), errorCode: z.string().optional() });

export async function channelWebhooks(channelID: string): Promise<ChannelWebhook[]> {
	const { webhooks } = await invokeTool<{ webhooks: ChannelWebhook[] }>('channel_webhook_list', { channelHint: channelID });
	return webhooks;
}

export async function deleteChannelWebhook({ channelID, webhookID }: ChannelWebhook): Promise<void> {
	await invokeTool('channel_webhook_delete', { channelHint: channelID, webhookHint: webhookID });
}

export function makeChannelWebhook(channelID: string, name: string): Promise<string> {
	return givenAddress('/api/v1/channel-webhooks', { channelID, name });
}

export function replaceWebhookAddress({ webhookID }: ChannelWebhook): Promise<string> {
	return givenAddress(`/api/v1/channel-webhooks/${webhookID}/address`, {});
}

async function givenAddress(path: string, document: Record<string, string>): Promise<string> {
	const response = await fetch(path, {
		method: 'POST',
		headers: { Authorization: `Bearer ${await memberAccessToken()}`, 'Content-Type': 'application/json' },
		body: JSON.stringify(document)
	});
	const answered: unknown = await response.json().catch(() => null);
	if (response.ok) return givenAddressSchema.parse(answered).address;
	const refusal = refusalSchema.safeParse(answered).data;
	throw new ToolRefused(refusal?.error ?? refusal?.message ?? `${path} answered ${response.status}`, refusal?.errorCode, response.status);
}
