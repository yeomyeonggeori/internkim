import { vocabularyOf, type RegisteredLabel } from '$lib/task/task-vocabulary';
import type { TaskLabelVocabulary } from '../catalog/tools';
import { WorkspaceTaskSize, WorkspaceTaskStatus } from '../catalog/workspace-task';
import { Refusal } from '../refusal';

export class LabelUnresolved extends Refusal {
	readonly status = 409;
	readonly errorCode: string;
	readonly failureStage = 'input_validation';
	readonly retryable = true;
	readonly safeRetry = true;

	constructor(
		readonly asked: string,
		readonly registered: string[],
		readonly outcome: 'ambiguous' | 'unregistered'
	) {
		super(
			outcome === 'ambiguous'
				? `${asked} matches more than one registered label`
				: `${asked} is not one of ${registered.join(', ')}`
		);
		this.errorCode = outcome === 'ambiguous' ? 'interaction_required' : 'task_label_unregistered';
	}

	get details() {
		return { hint: this.asked, registered: this.registered };
	}
}

export type CompanyLabels = {
	businesses: RegisteredLabel[];
	types: RegisteredLabel[];
	etcBusinessColor: string | undefined;
	etcTypeColor: string | undefined;
};

export function labelsOfVocabulary(vocabulary: unknown): CompanyLabels {
	const read = vocabularyOf(vocabulary);
	return {
		businesses: read.businesses ?? [],
		types: read.types ?? [],
		etcBusinessColor: read.etcBusinessColor,
		etcTypeColor: read.etcTypeColor
	};
}

export function registeredLabelsOf(labels: CompanyLabels): TaskLabelVocabulary {
	return {
		businesses: labels.businesses,
		types: labels.types,
		sizes: Object.values(WorkspaceTaskSize),
		statuses: Object.values(WorkspaceTaskStatus),
		...(labels.etcBusinessColor ? { etcBusinessColor: labels.etcBusinessColor } : {}),
		...(labels.etcTypeColor ? { etcTypeColor: labels.etcTypeColor } : {})
	};
}

export function namesOf(labels: RegisteredLabel[]): string[] {
	return labels.map((label) => label.name);
}

export type WrittenLabel = RegisteredLabel & { renamedFrom?: string };

export function labelsKeepingDescriptions(written: WrittenLabel[], current: RegisteredLabel[]): WrittenLabel[] {
	const descriptionOf = new Map(current.map((label) => [label.name, label.description]));
	return written.map((label) =>
		labelDescribedAs(label, label.description ?? descriptionOf.get(label.renamedFrom ?? label.name))
	);
}

function labelDescribedAs(label: WrittenLabel, description: string | undefined): WrittenLabel {
	const { name, color, renamedFrom } = label;
	const kept = description?.trim();
	return { name, ...(color ? { color } : {}), ...(kept ? { description: kept } : {}), ...(renamedFrom ? { renamedFrom } : {}) };
}

// A label a company never registered would answer a board filter nobody set up,
// so an unregistered one is refused with the list rather than written.
export function labelOf(
	registered: RegisteredLabel[],
	asked: string | undefined,
	fallback: string | null
): string | null {
	if (asked === undefined) return fallback;
	const written = asked.trim();
	if (!written) return null;
	const names = namesOf(registered);
	if (names.length === 0) return written;

	const exact = names.find((label) => label.toLowerCase() === written.toLowerCase());
	if (exact) return exact;

	const contained = names.filter((label) => label.toLowerCase().includes(written.toLowerCase()));
	if (contained.length === 1) return contained[0];
	throw new LabelUnresolved(asked, names, contained.length > 1 ? 'ambiguous' : 'unregistered');
}
