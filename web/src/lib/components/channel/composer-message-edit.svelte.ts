import type { DraftMentions } from '$lib/messenger/mention-draft';

export type MessageEditTarget = {
	messageID: string;
	text: string;
	mentions: DraftMentions | undefined;
};

export type StashedDraft = {
	isTranscribed?: boolean;
	text: string;
	mentions: DraftMentions;
};

const emptyDraft: StashedDraft = { text: '', mentions: { externalIDs: [], isEveryone: false } };

export class ComposerMessageEdit {
	original = $state<MessageEditTarget | undefined>(undefined);
	readonly isEditing = $derived(this.original !== undefined);
	#stashedDraft: StashedDraft = emptyDraft;

	isEditingMessage(target: MessageEditTarget): boolean {
		return this.original?.messageID === target.messageID;
	}

	hasChanged(currentValue: string): boolean {
		if (!this.original) return false;
		const trimmed = currentValue.trim();
		return trimmed !== '' && trimmed !== this.original.text.trim();
	}

	begin(target: MessageEditTarget, unsentDraft: StashedDraft): void {
		if (!this.original) this.#stashedDraft = unsentDraft;
		this.original = target;
	}

	end(): StashedDraft {
		const draft = this.#stashedDraft;
		this.forget();
		return draft;
	}

	forget(): void {
		this.original = undefined;
		this.#stashedDraft = emptyDraft;
	}
}
