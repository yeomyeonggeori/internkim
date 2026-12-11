import { z } from 'zod';
import type { RegisteredLabel } from '$lib/task/task-vocabulary';
import { taskLabelGetInputSchema, taskLabelGetResultSchema } from '../catalog/labels';
import { ToolOutcome } from '../catalog/protocol';

export type TaskLabelDraft = z.infer<typeof taskLabelGetInputSchema>;

export type DecidedTaskLabels = z.infer<typeof taskLabelGetResultSchema>;

export type TaskLabelDecider = (draft: TaskLabelDraft) => Promise<DecidedTaskLabels | null>;

export const leavesTaskLabelsUndecided: TaskLabelDecider = async () => null;

const answeredTaskLabelsSchema = z.object({
	outcome: z.literal(ToolOutcome.Succeeded),
	result: taskLabelGetResultSchema
});

export function decidedTaskLabelsOf(answer: unknown): DecidedTaskLabels | null {
	const parsed = answeredTaskLabelsSchema.safeParse(answer);
	return parsed.success ? parsed.data.result : null;
}

export const labelExamplesSchema = z.object({
	businesses: z.record(z.string(), z.array(z.string())),
	types: z.record(z.string(), z.array(z.string()))
});

export type LabelExamples = z.infer<typeof labelExamplesSchema>;

export const noLabelExamples: LabelExamples = { businesses: {}, types: {} };

export function taskLabelDraftOf(
	work: { title: string; note: string },
	labels: { businesses: RegisteredLabel[]; types: RegisteredLabel[] },
	examples: LabelExamples
): TaskLabelDraft {
	return {
		...work,
		businesses: labelDefinitionsOf(labels.businesses, examples.businesses),
		types: labelDefinitionsOf(labels.types, examples.types)
	};
}

function labelDefinitionsOf(labels: RegisteredLabel[], examplesByName: Record<string, string[]>) {
	return labels.map((label) => {
		const examples = examplesByName[label.name] ?? [];
		return {
			name: label.name,
			...(label.description ? { description: label.description } : {}),
			...(examples.length > 0 ? { examples } : {})
		};
	});
}

type LabelledWrite = { title?: string; note?: string; business?: string; type?: string; size?: string };

export function missesATaskLabel(written: LabelledWrite): boolean {
	return written.business === undefined || written.type === undefined || written.size === undefined;
}

export function withDecidedTaskLabels<Written extends LabelledWrite>(
	written: Written,
	decided: DecidedTaskLabels | null
): Written {
	if (!decided) return written;
	return {
		...written,
		business: written.business ?? (decided.business || undefined),
		type: written.type ?? decided.type,
		size: written.size ?? (decided.size || undefined)
	};
}

export type LabelsTheRecordDecided = { business: string | null; type: string | null };

export function labelsTheRecordDecided(
	asked: LabelledWrite,
	decided: DecidedTaskLabels | null
): LabelsTheRecordDecided | null {
	if (!decided) return null;
	const business = asked.business === undefined && decided.business ? decided.business : null;
	const type = asked.type === undefined && decided.type ? decided.type : null;
	return business || type ? { business, type } : null;
}
