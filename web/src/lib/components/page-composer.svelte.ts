import type { OutgoingMessage } from '$lib/components/channel/channel-composer.svelte';
import type { MessageEditTarget } from '$lib/components/channel/composer-message-edit.svelte';
import type { EditOutcome } from '$lib/components/channel/message-edit';
import type { MentionPerson } from '$lib/messenger/mention-candidates';
import type { DraftMentions } from '$lib/messenger/mention-draft';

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

class PageComposer {
	#registered: readonly ComposerDirection[] = [];
	#direction = $state.raw<ComposerDirection | undefined>(undefined);

	get direction(): ComposerDirection | undefined {
		return this.#direction;
	}

	direct(direction: ComposerDirection): () => void {
		this.#keep([...this.#registered, direction]);
		return () => this.#keep(this.#registered.filter((other) => other !== direction));
	}

	#keep(registered: readonly ComposerDirection[]): void {
		this.#registered = registered;
		this.#direction = registered.at(-1);
	}
}

export const pageComposer = new PageComposer();
