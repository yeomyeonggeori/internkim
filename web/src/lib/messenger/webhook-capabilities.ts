export const webhookPostCapability = 'webhook.post';
export const webhookAllowCapability = 'webhook.allow';

export type WebhookPost = {
	channelID: string;
	webhookName: string;
	message: string;
	sendID: string;
	sentAtSeconds: number;
};

export type WebhookAllowance = { memberID: string; channelID: string };
