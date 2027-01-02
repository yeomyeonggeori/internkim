import type { ChannelWebhook } from '../catalog/channel-webhook';
import type { RecordContext } from './company';

export type WebhookRecord = Pick<RecordContext, 'accountDirectory' | 'companyID' | 'requesterID'>;

export type WebhookRow = {
	id: string;
	channel_id: string;
	name: string;
	created_at: string;
	last_used_at: string | null;
	holder: { id: string; name: string | null; email: string | null; can_read_the_company: boolean } | null;
};

export const webhookColumns = 'id, channel_id, name, created_at, last_used_at, holder:holder_id (id, name, email, can_read_the_company)';

export function shownWebhook({ id, channel_id, name, holder, created_at, last_used_at }: WebhookRow): ChannelWebhook {
	return {
		webhookID: id,
		channelID: channel_id,
		name,
		...(holder ? { holder: { personID: holder.id, name: holder.name ?? holder.email ?? '' } } : {}),
		hasHolderLeft: !holder?.can_read_the_company,
		createdAt: created_at,
		...(last_used_at ? { lastUsedAt: last_used_at } : {})
	};
}
