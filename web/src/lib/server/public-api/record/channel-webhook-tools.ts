import { z } from 'zod';
import type { CompanyToolCall } from '$lib/server/remove-the-reported-message';
import type { ChannelWebhook, channelWebhookDeleteInputSchema, channelWebhookListInputSchema } from '../catalog/channel-webhook';
import { AccessRefused, InputRefused, Refusal, ServiceUnanswered, TargetMissing, refusalOfPostgresError } from '../refusal';
import { shownWebhook, webhookColumns, type WebhookRecord, type WebhookRow } from './channel-webhook-row';

const channelGetToolName = 'channel_get';
const firstRefusingStatus = 300;
const firstUnansweredStatus = 500;

const managingRoles = new Set(['owner', 'admin']);

const channelAnsweredSchema = z.object({
	result: z.object({ channelID: z.string().min(1), name: z.string(), ownRole: z.string().optional() })
});

const hostRefusalSchema = z.object({ message: z.string().optional(), error: z.string().optional(), errorCode: z.string().optional() });

type ManagedChannel = z.infer<typeof channelAnsweredSchema>['result'];

export async function channelWebhookList(
	context: WebhookRecord,
	input: z.infer<typeof channelWebhookListInputSchema>,
	askTheCompany: CompanyToolCall
): Promise<{ count: number; webhooks: ChannelWebhook[] }> {
	const channel = await channelTheRequesterManages(input.channelHint, askTheCompany);
	const webhooks = (await webhooksOf(context, channel.channelID)).map(shownWebhook);
	return { count: webhooks.length, webhooks };
}

export async function channelWebhookDelete(
	context: WebhookRecord,
	input: z.infer<typeof channelWebhookDeleteInputSchema>,
	askTheCompany: CompanyToolCall
): Promise<ChannelWebhook> {
	const channel = await channelTheRequesterManages(input.channelHint, askTheCompany);
	const webhooks = await webhooksOf(context, channel.channelID);
	const named = webhooks.find((webhook) => webhook.id === input.webhookHint) ?? webhooks.find((webhook) => webhook.name === input.webhookHint);
	if (!named) {
		throw new TargetMissing(`#${channel.name} has no webhook called ${input.webhookHint}. It has: ${webhooks.map((webhook) => webhook.name).join(', ') || 'none'}`);
	}
	const { error } = await context.accountDirectory.from('channel_webhook').delete().eq('id', named.id);
	if (error) throw refusalOfPostgresError(error);
	return shownWebhook(named);
}

async function webhooksOf(context: WebhookRecord, channelID: string): Promise<WebhookRow[]> {
	const { data, error } = await context.accountDirectory
		.from('channel_webhook')
		.select(webhookColumns)
		.eq('company_id', context.companyID)
		.eq('channel_id', channelID)
		.order('created_at')
		.returns<WebhookRow[]>();
	if (error) throw refusalOfPostgresError(error);
	return data ?? [];
}

async function channelTheRequesterManages(channelHint: string, askTheCompany: CompanyToolCall): Promise<ManagedChannel> {
	const answer = await askTheCompany(channelGetToolName, { channelHint }).catch((failure: unknown) => {
		if (failure instanceof Refusal) throw failure;
		return { status: 503, body: failure instanceof Error ? failure.message : String(failure) };
	});
	if (answer.status >= firstRefusingStatus) throw refusalOfTheCompany(answer);
	const channel = channelAnsweredSchema.parse(answer.body).result;
	if (!managingRoles.has(channel.ownRole ?? '')) throw new AccessRefused(`only an owner or an admin of #${channel.name} manages its webhooks`);
	return channel;
}

function refusalOfTheCompany(answer: { status: number; body: unknown }): Refusal {
	const said = hostRefusalSchema.safeParse(answer.body).data;
	const reason = said?.message || said?.error || `it answered ${answer.status}`;
	if (answer.status >= firstUnansweredStatus) {
		return new ServiceUnanswered(`the company's computer, which knows who manages a channel, did not answer: ${reason}`);
	}
	return answer.status === 403 ? new AccessRefused(reason) : new InputRefused(reason, said?.errorCode);
}
