import type { CurrencyCatalogueEntry } from '$lib/currency/currency-catalogue';

export const interpretationLanguages = ['ko', 'en', 'ja', 'zh', 'es', 'fr', 'de', 'pt', 'it', 'ru', 'hi', 'id', 'vi'] as const;

export type InterpretationLanguage = (typeof interpretationLanguages)[number];

export const interpretationModes = ['off', 'consecutive', 'simultaneous'] as const;

export type InterpretationMode = (typeof interpretationModes)[number];

export const interpretationTones = ['professional', 'casual'] as const;

export type InterpretationTone = (typeof interpretationTones)[number];

export type ExchangeRateSnapshot = { base: string; quote: string; rate: number; asOf: Date };

export type InterpretationSettings = {
	isTranscribing: boolean;
	mode: InterpretationMode;
	languages: [InterpretationLanguage, InterpretationLanguage];
	tone: InterpretationTone;
	exchangeRate: ExchangeRateSnapshot | null;
};

export type AgentActivity = 'resting' | 'listening' | 'translating' | 'speaking';

export type CurrencyConversion = { original: string; converted: string };

export type SpeakerGuess = { name: string; probability: number };

export type Speaker = { label: string; guess: SpeakerGuess | null; confirmedName: string | null };

export const shownGuessProbability = 0.6;

export type Utterance = {
	key: string;
	speakerLabel: string;
	language: string;
	spokenAt: Date;
	text: string;
	translation: string;
	conversions: CurrencyConversion[];
	isFinal: boolean;
};

export type SpeakerWording = { speaker: string; guessed: string };

export interface Interpreter {
	readonly activity: AgentActivity;
	readonly settings: InterpretationSettings;
	readonly utterances: Utterance[];
	readonly speakers: Speaker[];
	readonly speakingKey: string | null;
	readonly currencies: CurrencyCatalogueEntry[];
	skip(): void;
	replay(utteranceKey: string, language: InterpretationLanguage): void;
	applySettings(settings: InterpretationSettings): void;
	loadExchangeRate(base: string, quote: string): Promise<ExchangeRateSnapshot>;
}

export function speakerNamerOf(speakers: Speaker[], wording: SpeakerWording): (label: string) => string {
	const byLabel = new Map(speakers.map((speaker) => [speaker.label, speaker]));
	return (label) => speakerNameOf(label, byLabel.get(label), wording);
}

function speakerNameOf(label: string, speaker: Speaker | undefined, wording: SpeakerWording): string {
	if (label === '') return '';
	if (speaker?.confirmedName) return speaker.confirmedName;
	const voice = wording.speaker.replace('{label}', label);
	const guess = speaker?.guess;
	if (!guess || guess.probability < shownGuessProbability) return voice;
	return `${voice} · ${wording.guessed.replace('{name}', guess.name)}`;
}

export function isInterpretationLanguage(value: string): value is InterpretationLanguage {
	return interpretationLanguages.some((language) => language === value);
}

export function languageNameOf(language: string, locale: string): string {
	return new Intl.DisplayNames([locale], { type: 'language' }).of(language) ?? language;
}

export function ownLanguageNameOf(language: string): string {
	return languageNameOf(language, language);
}

export function rateLineOf(snapshot: ExchangeRateSnapshot, template: string, locale: string): string {
	const rate = new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumSignificantDigits: 6 }).format(snapshot.rate);
	const time = new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit' }).format(snapshot.asOf);
	return template.replace('{base}', snapshot.base).replace('{rate}', rate).replace('{quote}', snapshot.quote).replace('{time}', time);
}
