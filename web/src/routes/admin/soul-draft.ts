import { linesOf, listFrom } from '$lib/persona/user-draft';
import soulSchema from '../../../../internal/admind/persona-schema/soul.schema.json';
import type { LineField, Soul } from './soul-document';

export type SoulDraft = {
	lines: Record<LineField, string>;
	register: string;
	traits: string[];
	languageDefault: string;
	matchRequester: boolean;
	reason: string;
};

export type LineFault = { kind: 'tooMany' | 'tooLong'; limit: number };

export const soulTraitLimit = soulSchema.properties.tone.properties.traits.maxItems;

function oneLineEach(sentences: string[]): string {
	return linesOf(sentences.map((sentence) => listFrom(sentence).join(' ')));
}

export function soulDraftOf(soul: Soul): SoulDraft {
	return {
		lines: {
			values: oneLineEach(soul.values),
			boundaries: oneLineEach(soul.boundaries),
			workingStyle: oneLineEach(soul.workingStyle)
		},
		register: soul.register,
		traits: [...soul.traits],
		languageDefault: soul.languageDefault,
		matchRequester: soul.matchRequester,
		reason: ''
	};
}

export function soulOfDraft({ lines, register, traits, languageDefault, matchRequester }: SoulDraft): Soul {
	return {
		values: listFrom(lines.values),
		boundaries: listFrom(lines.boundaries),
		workingStyle: listFrom(lines.workingStyle),
		register,
		traits: [...traits],
		languageDefault,
		matchRequester
	};
}

export function lineFaultOf(field: LineField, written: string): LineFault | undefined {
	const { maxItems, items } = soulSchema.properties[field];
	const lines = [...new Set(listFrom(written))];
	if (lines.length > maxItems) return { kind: 'tooMany', limit: maxItems };
	if (lines.some((line) => [...line].length > items.maxLength)) return { kind: 'tooLong', limit: items.maxLength };
	return undefined;
}
