import type { Locale } from '$lib/i18n/locale';
import { blockablePartnerOf } from '$lib/messenger/blocked-direct-messages';
import { inboxPreviewOf } from '$lib/messenger/inbox-preview';
import type { ChannelMessage, ChannelSummary } from './channel-api';
import type { ReportTarget } from './report-flow.svelte';

export type MessageReportFacts = {
	isMine: boolean;
	agentExternalID: string | undefined;
	conversationID: string | undefined;
	locale: Locale;
};

function previewTextOf(message: ChannelMessage, locale: Locale): string {
	if (message.text.trim() !== '') return message.text;
	const attachmentKinds = (message.attachments ?? []).map((attachment) => attachment.kind);
	return inboxPreviewOf({ text: '', attachmentKinds }, locale);
}

export function messageReportTargetOf(message: ChannelMessage, facts: MessageReportFacts): ReportTarget | undefined {
	if (facts.isMine || message.isError || !facts.conversationID) return undefined;
	const isFromTheAgent = Boolean(facts.agentExternalID) && message.sender.externalID === facts.agentExternalID;
	if (!isFromTheAgent && !message.sender.memberID) return undefined;
	const previewText = previewTextOf(message, facts.locale);
	if (previewText === '') return undefined;
	return {
		reportedKind: isFromTheAgent ? 'agent' : 'message',
		conversationID: facts.conversationID,
		messageID: message.id,
		previewText,
		reportedName: message.sender.name
	};
}

export function partnerReportTargetOf(conversation: ChannelSummary): ReportTarget | undefined {
	const partner = blockablePartnerOf(conversation);
	if (!partner) return undefined;
	return { reportedKind: 'member', conversationID: conversation.id, reportedMemberID: partner.memberID, reportedName: partner.name };
}
