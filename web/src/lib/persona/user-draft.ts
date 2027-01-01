import userSchema from '../../../../internal/admind/persona-schema/user.schema.json';
import type { AgentUser } from '../../routes/admin/admin-types';
import { defaultSpeechRegister } from './registers';

export type UserDraft = {
	callMe: string;
	about: string;
	preferencesText: string;
	register: string;
	traits: string[];
	languageDefault: string;
};

export type ProfileChange = Omit<AgentUser, 'schemaVersion'>;

export const toneTraits = ['calm', 'warm', 'clear', 'concise', 'direct', 'playful', 'meticulous', 'energetic'];

export const toneTraitLimit = userSchema.properties.tone.properties.traits.maxItems;

const legacyTraitTokens: Record<string, string> = {
	차분한: 'calm',
	따뜻한: 'warm',
	또렷한: 'clear',
	간결한: 'concise'
};

export function linesOf(values: string[] | undefined): string {
	return (values ?? []).join('\n');
}

export function listFrom(textValue: string): string[] {
	return textValue
		.split('\n')
		.map((line) => line.trim())
		.filter(Boolean);
}

function traitTokensOf(traits: string[] | undefined): string[] {
	return (traits ?? []).map((trait) => legacyTraitTokens[trait] ?? trait);
}

export function userToDraft(user: AgentUser): UserDraft {
	return {
		callMe: user.callMe ?? '',
		about: user.about ?? '',
		preferencesText: linesOf(user.preferences),
		register: user.tone?.register ?? defaultSpeechRegister,
		traits: traitTokensOf(user.tone?.traits),
		languageDefault: user.language?.default ?? ''
	};
}

export function profileChangeOf(draft: UserDraft): ProfileChange {
	const languageDefault = draft.languageDefault.trim();
	return {
		callMe: draft.callMe.trim(),
		about: draft.about.trim(),
		preferences: listFrom(draft.preferencesText),
		tone: { register: draft.register, traits: draft.traits.slice(0, toneTraitLimit) },
		...(languageDefault ? { language: { default: languageDefault } } : {})
	};
}
