import type { StashedDraft } from './composer-message-edit.svelte';
import { isMentions, isRecord } from './held-message-storage';

function isStashedDraft(value: unknown): value is StashedDraft {
	return isRecord(value) && typeof value.text === 'string' && isMentions(value.mentions);
}

export function readComposerDraft(storageKey: string): StashedDraft | undefined {
	try {
		if (typeof localStorage === 'undefined') return undefined;
		const stored = localStorage.getItem(storageKey);
		if (stored === null) return undefined;
		const parsed: unknown = JSON.parse(stored);
		return isStashedDraft(parsed) ? parsed : undefined;
	} catch (refusal) {
		console.warn('the messenger could not read the draft it kept on this device', refusal);
		return undefined;
	}
}

export function keepComposerDraft(storageKey: string, draft: StashedDraft): void {
	try {
		if (typeof localStorage === 'undefined') return;
		if (draft.text.trim() === '') localStorage.removeItem(storageKey);
		else localStorage.setItem(storageKey, JSON.stringify(draft));
	} catch (refusal) {
		console.warn('the messenger could not keep the draft on this device', refusal);
	}
}
