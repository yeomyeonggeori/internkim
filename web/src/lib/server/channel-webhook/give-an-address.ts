import { z } from 'zod';
import { webhookAllowCapability, type WebhookAllowance } from '$lib/messenger/webhook-capabilities';
import { longestWebhookName, type ChannelWebhook } from '$lib/server/public-api/catalog/channel-webhook';
import { callCompany, type CompanyAnswer, type CompanyCallEnvironment, type CompanyCallTransport } from '$lib/server/public-api/company-call';
import { shownWebhook, webhookColumns, type WebhookRecord, type WebhookRow } from '$lib/server/public-api/record/channel-webhook-row';
import { AccessRefused, HostBehind, InputRefused, RecordAlreadyHolds, ServiceUnanswered, TargetMissing, refusalOfPostgresError } from '$lib/server/public-api/refusal';
import { mintedWebhookSecret, webhookAddressHashOf, webhookAddressOf } from './address';

export type WebhookGiver = WebhookRecord & { environment: CompanyCallEnvironment; appAddress: string; transport?: CompanyCallTransport };

export type WebhookWithItsAddress = { webhook: ChannelWebhook; address: string };

const newWebhookSchema = z.strictObject({
	channelID: z.string().min(1).max(256),
	name: z.string().trim().min(1).max(longestWebhookName).regex(/^\P{Cc}*$/u)
});

type NewWebhook = z.infer<typeof newWebhookSchema>;

export function newWebhookIn(document: unknown): NewWebhook {
	const asked = newWebhookSchema.safeParse(document);
	if (!asked.success) throw new InputRefused(`a webhook names its channelID and a name of one line and at most ${longestWebhookName} characters`);
	return asked.data;
}

const uniqueViolation = '23505';
const notTheManagerReason = 'not-owner-or-admin';
const statusesOfAHostWithoutWebhooks = new Set([400, 404, 501]);

const messengerRefusalSchema = z.object({ error: z.string().optional(), reason: z.string().optional() });

export async function webhookMade(giver: WebhookGiver, { channelID, name }: NewWebhook): Promise<WebhookWithItsAddress> {
	await webhooksLetIntoTheChannel(giver, channelID);
	const secret = mintedWebhookSecret();
	const { data, error } = await giver.accountDirectory
		.from('channel_webhook')
		.insert({ company_id: giver.companyID, channel_id: channelID, name, ...(await heldByTheRequester(giver, secret)) })
		.select(webhookColumns)
		.single<WebhookRow>();
	if (error?.code === uniqueViolation) throw new RecordAlreadyHolds(`the channel already has a webhook called ${name}`);
	if (error) throw refusalOfPostgresError(error);
	return { webhook: shownWebhook(data), address: webhookAddressOf(giver.appAddress, secret) };
}

export async function webhookAddressReplaced(giver: WebhookGiver, webhookID: string): Promise<WebhookWithItsAddress> {
	await webhooksLetIntoTheChannel(giver, await channelOfTheWebhook(giver, webhookID));
	const secret = mintedWebhookSecret();
	const { data, error } = await giver.accountDirectory
		.from('channel_webhook')
		.update({ ...(await heldByTheRequester(giver, secret)), paced_until: null })
		.eq('id', webhookID)
		.select(webhookColumns)
		.single<WebhookRow>();
	if (error) throw refusalOfPostgresError(error);
	return { webhook: shownWebhook(data), address: webhookAddressOf(giver.appAddress, secret) };
}

async function heldByTheRequester(giver: WebhookGiver, secret: string): Promise<{ holder_id: string; address_hash: string | null }> {
	return { holder_id: giver.requesterID, address_hash: await webhookAddressHashOf(secret) };
}

async function channelOfTheWebhook(giver: WebhookGiver, webhookID: string): Promise<string> {
	if (!z.uuid().safeParse(webhookID).success) throw new InputRefused('a webhook is named by its webhookID');
	const { data, error } = await giver.accountDirectory
		.from('channel_webhook')
		.select('channel_id')
		.eq('company_id', giver.companyID)
		.eq('id', webhookID)
		.maybeSingle<{ channel_id: string }>();
	if (error) throw refusalOfPostgresError(error);
	if (!data) throw new TargetMissing(`the company has no webhook ${webhookID}`);
	return data.channel_id;
}

async function webhooksLetIntoTheChannel(giver: WebhookGiver, channelID: string): Promise<void> {
	const allowance: WebhookAllowance = { memberID: giver.requesterID, channelID };
	const answer = await callCompany(giver.environment, giver.companyID, webhookAllowCapability, allowance, { transport: giver.transport })
		.catch((failure: unknown): CompanyAnswer => ({ status: 503, body: { error: failure instanceof Error ? failure.message : String(failure) } }));
	if (answer.status === 200) return;
	const said = messengerRefusalSchema.safeParse(answer.body).data;
	const reason = said?.error || `it answered ${answer.status}`;
	if (said?.reason === notTheManagerReason) throw new AccessRefused('only an owner or an admin of the channel makes a webhook for it');
	if (statusesOfAHostWithoutWebhooks.has(answer.status)) {
		throw new HostBehind("webhooks are newer than the release the company's computer runs. An administrator updates it under Host in the app's settings.");
	}
	if (answer.status === 409) throw new InputRefused(reason);
	throw new ServiceUnanswered(`the company's computer, which lets webhooks into a channel, did not answer: ${reason}`);
}
