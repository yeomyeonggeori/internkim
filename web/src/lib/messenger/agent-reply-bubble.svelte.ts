import { fetchChannelChanges, fetchChannelConversation, type ChannelConversationChanges, type ChannelConversation } from '$lib/components/channel/channel-api';
import type { FollowedSession } from '$lib/components/channel/send-to-session';
import { agentWorkingRefreshIntervalMs } from '$lib/components/channel/agent-working';
import type { CompanyEvent } from '$lib/company-event';
import { onCompanyEvent } from '$lib/host-bridge';
import {
	followAfterEvent,
	followAfterRead,
	followSession,
	hidingDelayOf,
	isAwaitingReply,
	isReplyPossiblyIn,
	replyBubbleViewOf,
	type ReplyBubbleView,
	type ReplyFollow
} from './agent-reply-follow';

class AgentReplyBubble {
	#follow = $state.raw<ReplyFollow | undefined>(undefined);
	#stopHearing: (() => void) | undefined;
	#hidingTimer: ReturnType<typeof setTimeout> | undefined;
	#readingTimer: ReturnType<typeof setTimeout> | undefined;

	get session(): ReplyFollow | undefined {
		return this.#follow;
	}

	get view(): ReplyBubbleView | undefined {
		return this.#follow && replyBubbleViewOf(this.#follow);
	}

	follow(session: FollowedSession): void {
		const earlier = this.#follow;
		this.dismiss();
		this.#follow = followSession(session, earlier);
		this.#stopHearing = onCompanyEvent((event) => this.#hear(event));
		this.#scheduleReading();
	}

	dismiss(): void {
		this.#stopHearing?.();
		this.#stopHearing = undefined;
		clearTimeout(this.#hidingTimer);
		clearTimeout(this.#readingTimer);
		this.#follow = undefined;
	}

	#hear(event: CompanyEvent): void {
		const follow = this.#follow;
		if (!follow) return;
		this.#change(followAfterEvent(follow, event, Date.now()));
		if (isReplyPossiblyIn(follow, event)) void this.#readReply(follow).catch(warnUnread);
	}

	#scheduleReading(): void {
		clearTimeout(this.#readingTimer);
		const follow = this.#follow;
		if (!follow || !isAwaitingReply(follow, Date.now())) return;
		this.#readingTimer = setTimeout(async () => {
			await this.#readReply(follow).catch(warnUnread);
			if (this.#follow?.sentAt === follow.sentAt) this.#scheduleReading();
		}, agentWorkingRefreshIntervalMs);
	}

	async #readReply(follow: ReplyFollow): Promise<void> {
		const read = await readSince(follow);
		const current = this.#follow;
		if (current?.rootID !== follow.rootID || current.sentAt !== follow.sentAt) return;
		this.#change(followAfterRead(current, read.messages, read.currentUserID, Date.now()));
	}

	#change(next: ReplyFollow): void {
		if (next === this.#follow) return;
		this.#follow = next;
		this.#scheduleHiding(next);
		this.#scheduleReading();
	}

	#scheduleHiding(follow: ReplyFollow): void {
		clearTimeout(this.#hidingTimer);
		const delay = hidingDelayOf(follow, Date.now());
		if (delay === undefined) return;
		this.#hidingTimer = setTimeout(() => this.dismiss(), delay);
	}
}

function warnUnread(failure: unknown): void {
	console.warn('the reply to the session could not be read', failure);
}

async function readSince(follow: ReplyFollow): Promise<ChannelConversationChanges | ChannelConversation> {
	return (await fetchChannelChanges(follow.channelID, follow.sentAt)) ?? fetchChannelConversation(follow.channelID);
}

export const agentReplyBubble = new AgentReplyBubble();
