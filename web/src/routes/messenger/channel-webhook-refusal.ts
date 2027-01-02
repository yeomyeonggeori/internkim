import { isRefusalCode } from '$lib/public-api-call';
import { userFacingFailure } from '$lib/user-facing-failure';

type WebhookRefusalText = { webhookNameTaken: string; webhooksNeedNewerHost: string; notChannelManager: string };

export function channelWebhookRefusalText(failure: unknown, text: WebhookRefusalText, fallback: string): string {
	if (isRefusalCode(failure, 'record_duplicate')) return text.webhookNameTaken;
	if (isRefusalCode(failure, 'host_behind')) return text.webhooksNeedNewerHost;
	return userFacingFailure('a channel webhook did not change', failure, { failed: fallback, denied: text.notChannelManager });
}
