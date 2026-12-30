import type { OutgoingMessage } from '$lib/components/channel/channel-composer.svelte';
import type { MessageEditTarget } from '$lib/components/channel/composer-message-edit.svelte';
import type { EditOutcome } from '$lib/components/channel/message-edit';
import type { MentionPerson } from '$lib/messenger/mention-candidates';
import type { DraftMentions } from '$lib/messenger/mention-draft';
import { LatestRegistered } from '$lib/stores/latest-registered.svelte';

export type ComposerDirection = {
	placeholder: string;
	send: (message: OutgoingMessage) => Promise<void>;
	participants?: MentionPerson[];
	isGroup?: boolean;
	disabled?: boolean;
	isSending?: boolean;
	editing?: MessageEditTarget;
	draftKey?: string;
	onSaveEdit?: (text: string, mentions: DraftMentions) => Promise<EditOutcome>;
	onCancelEdit?: () => void;
	onTyping?: () => void;
	onCapture?: () => void;
	hearsRequester?: boolean;
	isStoppable?: boolean;
	stop?: () => void;
};

export const pageComposer = new LatestRegistered<ComposerDirection>();
