export const archivedChannelsListCapability = 'person.channels.archived.list';
export const channelArchivePath = '/agent/api/buzz-channel-archive';

export type ChannelArchiveAction = 'archive' | 'restore' | 'delete';

const actionOfCapability: Record<string, ChannelArchiveAction> = {
	'person.channel.archive': 'archive',
	'person.channel.restore': 'restore',
	'person.channel.archived.delete': 'delete'
};

type Answered = { status: number; body: unknown };

export type ChannelArchiveAsking = {
	emailOf: () => Promise<string | null>;
	read: (requesterEmail: string) => Promise<Answered>;
	change: (requesterEmail: string, channelID: string, action: ChannelArchiveAction) => Promise<Answered>;
};

export function isChannelArchiveCapability(capability: string): boolean {
	return capability === archivedChannelsListCapability || Object.hasOwn(actionOfCapability, capability);
}

function refusalNamingItsReason(answered: Answered): Answered {
	if (answered.status < 300 || typeof answered.body !== 'string') return answered;
	return { status: answered.status, body: { error: answered.body.trim() } };
}

export async function serveChannelArchive(
	asking: ChannelArchiveAsking,
	capability: string,
	body: Record<string, unknown>
): Promise<Answered> {
	const requesterEmail = await asking.emailOf();
	if (!requesterEmail) return { status: 409, body: { error: 'this member has no address to ask as' } };
	if (capability === archivedChannelsListCapability) return refusalNamingItsReason(await asking.read(requesterEmail));
	const channelID = typeof body.conversationID === 'string' ? body.conversationID.trim() : '';
	if (!channelID) return { status: 400, body: { error: 'conversationID names the channel' } };
	return refusalNamingItsReason(await asking.change(requesterEmail, channelID, actionOfCapability[capability]));
}
