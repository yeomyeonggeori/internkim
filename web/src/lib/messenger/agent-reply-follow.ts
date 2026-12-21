import { agentReplyTimeoutMs } from '$lib/components/channel/agent-working';
import type { ChannelMessage } from '$lib/components/channel/channel-api';
import type { FollowedSession } from '$lib/components/channel/send-to-session';
import { messageArrivedEventKind, type CompanyEvent } from '$lib/company-event';
import { bareIDOf, liveWorkAfterEvent, liveWorkShownIn, saidEventKind, type LiveWork, type ShownStep } from './agent-work';
import { isRelayResumed } from './relay-resumed';

export const replyLingerMilliseconds = 6000;

export type ReplyFollow = FollowedSession & {
	works: LiveWork[];
	reply?: ChannelMessage;
	repliedAt?: number;
	earlierReplyIDs: string[];
};

export type ReplyBubbleView = { kind: 'work'; steps: ShownStep[] } | { kind: 'reply'; message: ChannelMessage };

export function followSession(session: FollowedSession, earlier?: ReplyFollow): ReplyFollow {
	if (earlier?.rootID !== session.rootID) return { ...session, works: [], earlierReplyIDs: [] };
	const shownReplyIDs = earlier.reply ? [earlier.reply.id] : [];
	return { ...session, works: [], earlierReplyIDs: [...earlier.earlierReplyIDs, ...shownReplyIDs] };
}

export function isAwaitingReply(follow: ReplyFollow, now: number): boolean {
	return replyBubbleViewOf(follow).kind === 'work' && now - Date.parse(follow.sentAt) < agentReplyTimeoutMs;
}

export function sessionToContinue(follow: ReplyFollow | undefined): Omit<FollowedSession, 'sentAt'> | undefined {
	return follow && { channelID: follow.channelID, rootID: follow.rootID };
}

export function followAfterEvent(follow: ReplyFollow, event: CompanyEvent, now: number): ReplyFollow {
	const works = liveWorkAfterEvent(follow.works, event, follow.channelID, now);
	return works === follow.works ? follow : { ...follow, works };
}

export function isReplyPossiblyIn(follow: ReplyFollow, event: CompanyEvent): boolean {
	if (isRelayResumed(event)) return true;
	if (event.kind !== messageArrivedEventKind && event.kind !== saidEventKind) return false;
	if (bareIDOf(event.conversationID ?? '') !== bareIDOf(follow.channelID)) return false;
	return event.threadRootID === undefined || bareIDOf(event.threadRootID) === follow.rootID;
}

export function followAfterRead(follow: ReplyFollow, messages: ChannelMessage[], readerID: string, now: number): ReplyFollow {
	const reply = messages.findLast((message) => isReplyIn(follow, message, readerID));
	if (!reply || isSameReply(reply, follow.reply)) return follow;
	return { ...follow, reply, repliedAt: reply.id === follow.reply?.id ? follow.repliedAt : now };
}

export function replyBubbleViewOf(follow: ReplyFollow): ReplyBubbleView {
	const running = runningStepsOf(follow);
	if (running) return { kind: 'work', steps: running };
	if (follow.reply) return { kind: 'reply', message: follow.reply };
	return { kind: 'work', steps: [] };
}

export function hidingDelayOf(follow: ReplyFollow, now: number): number | undefined {
	const view = replyBubbleViewOf(follow);
	if (view.kind !== 'reply' || view.message.interaction) return undefined;
	return Math.max(0, replyLingerMilliseconds - (now - (follow.repliedAt ?? now)));
}

function runningStepsOf(follow: ReplyFollow): ShownStep[] | undefined {
	const repliedAt = follow.repliedAt ?? Number.NEGATIVE_INFINITY;
	const heardSinceReply = follow.works.filter((work) => work.heardAt > repliedAt);
	const loaded = new Set(follow.reply ? [follow.reply.id] : []);
	const running = liveWorkShownIn(heardSinceReply, follow.rootID, loaded).find((work) =>
		work.steps.some((step) => step.status === 'in_progress')
	);
	return running?.steps;
}

function isReplyIn(follow: ReplyFollow, message: ChannelMessage, readerID: string): boolean {
	if (message.threadRootId !== follow.rootID || message.id === follow.rootID) return false;
	return message.sender.id !== readerID && !follow.earlierReplyIDs.includes(message.id);
}

function isSameReply(reply: ChannelMessage, shown: ChannelMessage | undefined): boolean {
	return reply.id === shown?.id && reply.text === shown.text && Boolean(reply.interaction) === Boolean(shown.interaction);
}
