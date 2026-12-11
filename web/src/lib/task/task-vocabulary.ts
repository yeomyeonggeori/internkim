import { taskSizes } from '$lib/task/task-sizes';
import type { TaskDefinitions } from '../../routes/task/task-types';

export type RegisteredLabel = { name: string; color?: string; description?: string };

export type TaskVocabulary = {
	businesses?: RegisteredLabel[];
	types?: RegisteredLabel[];
	etcBusinessColor?: string;
	etcTypeColor?: string;
};

export function colourOf(entry: RegisteredLabel): string {
	if (entry.color) return entry.color;
	let hash = 0;
	for (const character of entry.name) hash = (hash * 31 + character.codePointAt(0)!) % 360;
	return `hsl(${hash} 62% 45%)`;
}

export function taskDefinitionsOf(vocabulary: TaskVocabulary): TaskDefinitions {
	const businesses = vocabulary.businesses ?? [];
	const types = vocabulary.types ?? [];
	return {
		categories: businesses.map((business) => business.name),
		categoryColors: coloursOf(businesses),
		categoryDescriptions: descriptionsOf(businesses),
		types: types.map((type) => type.name),
		typeColors: coloursOf(types),
		typeDescriptions: descriptionsOf(types),
		etcBusinessColor: vocabulary.etcBusinessColor,
		etcTypeColor: vocabulary.etcTypeColor,
		sizes: taskSizes()
	};
}

function coloursOf(entries: RegisteredLabel[]): Record<string, string> {
	return Object.fromEntries(entries.flatMap((entry) => (entry.color ? [[entry.name, entry.color]] : [])));
}

function descriptionsOf(entries: RegisteredLabel[]): Record<string, string> {
	return Object.fromEntries(entries.flatMap((entry) => (entry.description ? [[entry.name, entry.description]] : [])));
}

export function taskVocabularyOfDefinitions(definitions: Omit<TaskDefinitions, 'sizes'>): TaskVocabulary {
	return {
		businesses: definitions.categories.map((name) =>
			registeredLabelFor(name, definitions.categoryColors, definitions.categoryDescriptions)
		),
		types: definitions.types.map((name) => registeredLabelFor(name, definitions.typeColors, definitions.typeDescriptions)),
		...(definitions.etcBusinessColor ? { etcBusinessColor: definitions.etcBusinessColor } : {}),
		...(definitions.etcTypeColor ? { etcTypeColor: definitions.etcTypeColor } : {})
	};
}

function registeredLabelFor(
	name: string,
	colors: Record<string, string> | undefined,
	descriptions: Record<string, string> | undefined
): RegisteredLabel {
	const color = colors?.[name];
	const description = descriptions?.[name]?.trim();
	return { name, ...(color ? { color } : {}), ...(description ? { description } : {}) };
}

export type LabelRenames = { businesses: Record<string, string>; types: Record<string, string> };

export const noLabelRenames: LabelRenames = { businesses: {}, types: {} };

export function labelsRenamed<Label extends { name: string }>(
	labels: Label[],
	renamedFrom: Record<string, string>
): Array<Label & { renamedFrom?: string }> {
	return labels.map((label) => {
		const previous = renamedFrom[label.name];
		return previous && previous !== label.name ? { ...label, renamedFrom: previous } : label;
	});
}

export function labelRenamedTo(renames: Record<string, string>, previous: string, next: string): Record<string, string> {
	if (previous === next) return renames;
	const { [previous]: original = previous, ...others } = renames;
	return original === next ? others : { ...others, [next]: original };
}

export function vocabularyOf(value: unknown): TaskVocabulary {
	if (typeof value !== 'object' || value === null) return {};
	const record = value as Record<string, unknown>;
	return {
		businesses: registeredLabelsOf(record.businesses),
		types: registeredLabelsOf(record.types),
		etcBusinessColor: colourValueOf(record.etcBusinessColor),
		etcTypeColor: colourValueOf(record.etcTypeColor)
	};
}

function colourValueOf(value: unknown): string | undefined {
	return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function registeredLabelsOf(value: unknown): RegisteredLabel[] {
	if (!Array.isArray(value)) return [];
	return value.filter((entry): entry is RegisteredLabel => {
		return typeof entry === 'object' && entry !== null && typeof (entry as RegisteredLabel).name === 'string';
	});
}
