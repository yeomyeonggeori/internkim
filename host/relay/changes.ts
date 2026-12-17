import { channelChangedEventKind, messageChangedEventKind } from '../../web/src/lib/company-event';
import { externalIDs } from './arrived';

export const changesPath = '/changed';
export const deliveredChangeKinds = [messageChangedEventKind, channelChangedEventKind];

export type Change = {
	subject: 'message' | 'channel';
	conversationID: string;
	recipientExternalIDs: string[];
};

export type ChangeTellerDependencies = {
	memberIDsOf: (externalIDs: string[]) => Promise<Map<string, string>>;
	deliver: (event: Record<string, unknown>, audienceMemberIDs: string[]) => void;
};

export function readChange(offered: unknown): Change | null {
	if (typeof offered !== 'object' || offered === null) return null;
	const held: Record<string, unknown> = { ...offered };
	const conversationID = typeof held.conversationID === 'string' ? held.conversationID.trim() : '';
	if (!conversationID || (held.subject !== 'message' && held.subject !== 'channel')) return null;
	return { subject: held.subject, conversationID, recipientExternalIDs: externalIDs(held.recipientExternalIDs, '') };
}

export function changeTeller(dependencies: ChangeTellerDependencies): (change: Change) => Promise<number> {
	return async (change) => {
		const audience = [...new Set((await dependencies.memberIDsOf(change.recipientExternalIDs)).values())];
		if (audience.length === 0) return 0;
		const kind = change.subject === 'message' ? messageChangedEventKind : channelChangedEventKind;
		dependencies.deliver({ kind, conversationID: change.conversationID }, audience);
		return audience.length;
	};
}
