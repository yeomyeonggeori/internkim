import { z } from 'zod';
import { WorkspaceTaskSize } from './workspace-task';

const labelDescriptionMeaning = "What work belongs under this label, in the company's own words. A new task's business or type is decided from these descriptions, and only when every label of that kind has one.";

export const registeredLabelSchema = z.strictObject({
  name: z.string(),
  color: z.string().optional(),
  description: z.string().describe(labelDescriptionMeaning).optional(),
});

export const taskLabelVocabularySchema = z.strictObject({
  businesses: z.array(registeredLabelSchema),
  types: z.array(registeredLabelSchema),
  sizes: z.array(z.string()),
  statuses: z.array(z.string()),
  etcBusinessColor: z.string().optional(),
  etcTypeColor: z.string().optional(),
});

export const taskTypeDescription = 'Choose the matching company type from registeredLabels.types in task_list, using the meaning of the work. Read the current definitions when they are not already available. Send an empty string when no type fits; it is stored as null and displayed as Other in the user\'s language. Never invent a label.';

const writtenLabelSchema = z.strictObject({
  name: z.string().min(1).max(128).describe('The label as people read it on a task.'),
  color: z.string().max(64).describe('CSS colour the board paints this label in. Omit to let one be derived from the name.').optional(),
  description: z.string().max(500).describe(`${labelDescriptionMeaning} Omit it to keep the description the label already has; an empty string removes it.`).optional(),
  renamedFrom: z.string().min(1).max(128).describe("The label's current name, when this write renames it. Every task, deal and invitation filed under that name moves to this one; naming a label that stays on the list merges the two. Omit it for a label that keeps its name.").optional(),
});

export const taskVocabularySetInputSchema = z.strictObject({
  businesses: z.array(writtenLabelSchema)
    .describe('The business labels this company runs, replacing the whole list. Read registeredLabels from a task_list result first and send it back with what changes. Omit it to keep the current list.')
    .optional(),
  types: z.array(writtenLabelSchema)
    .describe('The task type labels this company runs, replacing the whole list. Omit it to keep the current list.')
    .optional(),
  etcBusinessColor: z.string().max(64).describe('Colour for work carrying no business label. Omit it to keep the current one.').optional(),
  etcTypeColor: z.string().max(64).describe('Colour for work carrying no type label. Omit it to keep the current one.').optional(),
});

export const taskVocabularySetInputIntentSchema = taskVocabularySetInputSchema.partial();

export const taskLabelGetToolName = 'task_label_get';

const labelDefinitionSchema = z.strictObject({
  name: z.string().min(1).max(128).describe('The label as people read it on a task.'),
  description: z.string().max(500).describe('What work belongs under this label, in the company\'s own words. Omit it when the company wrote none.').optional(),
  examples: z.array(z.string().max(256)).max(8).describe('Titles of recent work people filed under this label, newest first.').optional(),
});

export const taskLabelGetInputSchema = z.strictObject({
  title: z.string().min(1).describe('The title of the task being added.'),
  note: z.string().describe('The note the task is added with. Omit it when there is none.').optional(),
  businesses: z.array(labelDefinitionSchema).max(64).describe('The business labels the company files work under. Omit it to leave the business undecided.').optional(),
  types: z.array(labelDefinitionSchema).max(64).describe('The type labels the company files work under. Omit it to leave the type undecided.').optional(),
});

export const taskLabelGetResultSchema = z.strictObject({
  business: z.string().describe('The registered business this work is for, or an empty string when none was decided.'),
  type: z.string().describe('The registered type this work is, or an empty string when none fits.'),
  size: z.union([z.enum(WorkspaceTaskSize), z.literal('')]).describe('The effort size from the company rubric, or an empty string when none was decided.'),
});
