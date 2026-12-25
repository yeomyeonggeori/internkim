import { currentLocale } from '$lib/i18n/locale.svelte';
import { createPageText } from '$lib/i18n/page-text.svelte';
import { languageAutonym } from '$lib/persona/languages';
import { speechRegisterName } from '$lib/persona/registers';
import { companySettingsText } from '../settings/text';
import { learningSoulText } from './learning-soul-text';
import type { Soul, SoulChange } from './soul-document';

const text = createPageText(learningSoulText);
const settingsText = createPageText(companySettingsText);

export function traitNameOf(trait: string): string {
	const labels: Record<string, string> = settingsText.persona.toneTraits;
	return labels[trait] || trait;
}

function languageNameOf(soul: Soul): string {
	if (!soul.languageDefault) return soul.matchRequester ? text.matchRequester : '';
	const language = languageAutonym(soul.languageDefault);
	return soul.matchRequester ? text.matchRequesterAfter.replace('{language}', language) : language;
}

export function speechOf(soul: Soul): string {
	return [speechRegisterName(soul.register, currentLocale.value), soul.traits.map(traitNameOf).join(', '), languageNameOf(soul)]
		.filter(Boolean)
		.join(' · ');
}

export function changedFieldName(change: SoulChange): string {
	return text[change.field];
}

export function changedValueOf(change: SoulChange, value: string | string[] | Soul): string {
	if (typeof value === 'string') return change.field === 'register' ? speechRegisterName(value, currentLocale.value) : value;
	if (Array.isArray(value)) return value.map(traitNameOf).join(' · ') || text.none;
	return languageNameOf(value) || text.none;
}
