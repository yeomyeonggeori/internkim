import { attendanceChangeReasons } from '$lib/attendance/change-reason';
import { z } from 'zod';
import { savedAttendanceEventSchema } from '$lib/attendance/recorded-attendance';
import { currentAttendanceSchema } from '$lib/attendance/current-attendance';
import { attendanceTeamPageInputSchema, attendanceTeamPageSchema } from '$lib/attendance/team-page';
import { listedScheduleSchema, repeatPolicies, scheduleKinds, scheduleStatuses } from '$lib/schedule/scheduled-task';
import { taskSizes } from '$lib/task/task-sizes';

import {
  CapabilityAnsweredBy,
  CapabilityEstimatedLatency,
  CapabilityModelVisibility,
  CapabilitySideEffect,
  ResourceEffectIdentity,
} from './protocol';
import { describePersonHint, describePersonHints } from './person-hint';

import { browserToolDefinitions } from './browser';
import { desktopToolDefinitions } from './desktop';
import { companyToolDefinitions } from './company';
import { dataRoomToolDefinitions } from './data-room';
import { taskInvitationToolDefinitions } from './task-invitation';
import { calendarSubscriptionToolDefinitions } from './calendar-subscription';
import { circleToolDefinitions } from './circle';
import { hostToolDefinitions } from './host';
import { hostComputerToolDefinitions } from './host-computer';
import { hostHandoffToolDefinitions } from './host-handoff';
import { channelToolDefinitions } from './channel';
import { conversationToolDefinitions } from './conversation';
import { messageAttachmentSchema, messageDetailFields, messageReadingToolDefinitions } from './message-reading';
import { channelOrderToolDefinitions } from './channel-order';
import { consentToolDefinitions } from './consent';
import { personAccessToolDefinitions } from './person-access';
import { personAccountToolDefinitions } from './person-account';
import { crmToolDefinitions } from './crm';
import { taskReportToolDefinitions } from './task-report';
import { leaveWorkingDaysToolDefinitions } from './leave-working-days';
import { attendanceWorkStatusToolDefinitions } from './work-status';
import { currencyToolDefinitions } from './currency';
import { dataRoomShownToolDefinitions } from './data-room-shown';
import {
  taskLabelGetInputSchema,
  taskLabelGetResultSchema,
  taskLabelGetToolName,
  taskLabelVocabularySchema,
  taskTypeDescription,
  taskVocabularySetInputIntentSchema,
  taskVocabularySetInputSchema,
} from './labels';
import {
  buildCapabilityCatalog,
  ResourceMutationEffect,
  type ApprovalOverride,
  type CapabilityToolCatalog,
  type CapabilityToolDefinition,
} from './definition';
import { mailToolDefinitions } from './mail';
import { memoryToolDefinitions } from './memory';
import { changedIdentitiesSchema } from './changed-identities';
import { notificationToolDefinitions } from './notifications';
import { speechToolDefinitions } from './speech';
import { peopleToolDefinitions } from './people';
import { personaToolDefinitions } from './persona';
import { personaLearningToolDefinitions } from './persona-learning';
import { settingsToolDefinitions } from './settings';
import { modelRuleToolDefinitions } from './model-rule';
import { secretToolDefinitions } from './secret';
import { pluginToolDefinitions } from './plugin';
import { reportAndBlockToolDefinitions } from './reports-and-blocks';
import { connectionToolDefinitions } from './connection';
import { billingToolDefinitions } from './billing';
import { creditsToolDefinitions } from './credits';
import { fileStorageToolDefinitions } from './file-storage';
import { fileUploadToolDefinitions } from './file-upload';
import { workspaceFileToolDefinitions } from './workspace-file';
import { callAgainUntilReady, downloadableFileResultSchema, downloadAddressLifetime } from './downloadable-file';
import { personPictureToolDefinitions } from './person-picture';
import { attachedFileNaming, attachmentsSchema } from './attachments';
import {
  WorkspaceTaskInitialStatus,
  WorkspaceTaskScope,
  WorkspaceTaskSize,
  WorkspaceTaskStatus,
} from './workspace-task';
import { listCursorSchema, listLimitSchema, listNextCursorSchema, listTotalCountSchema } from './list-page';

export {
  WorkspaceTaskInitialStatus,
  WorkspaceTaskScope,
  WorkspaceTaskSize,
  WorkspaceTaskStatus,
};
// Whose records to read is one question with three answers, and the commonest
// one costs nothing to ask for. A company-wide read is a constant rather than a
// roll call of every member.
function personHintsDescription(records: string): string {
  return `${describePersonHints(`The people whose ${records} to read`)} Omit it for the requester's own, which is the usual case. Do not send it together with scope.`;
}

function whoseScopeDescription(records: string): string {
  return `Set to all to read the whole company's ${records}. Omit it for the requester's own; name people in personHints instead of listing everyone. Sending both is refused.`;
}

const momentDescription = 'ISO 8601 with timezone offset for a moment, or YYYY-MM-DD for a whole day.';
const weekdaySchema = z.enum(['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']);
const startWeekdayDescription = 'Expected weekday of startsAt (Sun..Sat). Pass whenever the requester named a weekday; refused with the real calendar if startsAt falls on another day.';
const endWeekdayDescription = 'Expected weekday of endsAt (Sun..Sat). Pass whenever the requester named a weekday; refused with the real calendar if endsAt falls on another day.';
const resourceIDSchema = z.string()
  .min(1)
  .regex(/^\S(?:.*\S)?$/, 'Resource identity must not have leading or trailing whitespace.');

export enum CalendarToolName {
  Add = 'event_add',
  List = 'event_list',
  Update = 'event_update',
  Delete = 'event_delete',
}

export enum CalendarEntrySource {
  Event = 'event',
  Leave = 'leave',
}

export enum MessageToolName {
  Context = 'message_context',
  Search = 'message_search',
  Send = 'message_send',
  Update = 'message_update',
  Delete = 'message_delete',
  QuestionAnswer = 'message_question_answer',
  AttachmentDownload = 'message_attachment_download',
  ReactionAdd = 'message_reaction_add',
  ReactionDelete = 'message_reaction_delete',
  ConversationHide = 'conversation_hide',
  ConversationReveal = 'conversation_reveal',
}

export enum MessageTargetType {
  DirectMessage = 'directMessage',
  CurrentThread = 'currentThread',
  CurrentChannel = 'currentChannel',
  Channel = 'channel',
}

export enum MessageSender {
  Requester = 'requester',
  Agent = 'agent',
}

export enum MessageSearchScope {
  CurrentThread = 'currentThread',
  CurrentChannel = 'currentChannel',
  DirectMessage = 'directMessage',
  Channel = 'channel',
}

export enum MessageAuthor {
  Assistant = 'assistant',
  Requester = 'requester',
  Anyone = 'anyone',
}

export enum MessageDeliveryStatus {
  Sent = 'sent',
  Updated = 'updated',
  Deleted = 'deleted',
}

export enum DocumentToolName {
  Read = 'document_read',
}

export enum ImageToolName {
  Read = 'image_read',
}

export enum ArtifactToolName {
  Review = 'artifact_review',
}

export enum WebToolName {
  Search = 'web_search',
  Fetch = 'web_fetch',
}

export enum ArtifactKind {
  Slides = 'slides',
  PowerPoint = 'pptx',
  Word = 'docx',
  PDF = 'pdf',
}

export enum ArtifactIssueSeverity {
  Blocking = 'blocking',
  Warning = 'warning',
  Information = 'info',
}

export enum ArtifactIssueCategory {
  TextFit = 'textFit',
  Layout = 'layout',
  VisualHierarchy = 'visualHierarchy',
  ContentDensity = 'contentDensity',
  TemplateSmell = 'templateSmell',
  Responsiveness = 'responsiveness',
  RenderFidelity = 'renderFidelity',
}

const approvedWhenScheduled: ApprovalOverride = {
  required: true,
  because: 'A schedule acts later with nobody there to approve each run, so it is approved when it is made.',
};

export enum ArtifactEvidenceMimeType {
  PNG = 'image/png',
  JPEG = 'image/jpeg',
}

export enum ScheduleToolName {
  List = 'schedule_list',
  Create = 'schedule_create',
  Update = 'schedule_update',
  Cancel = 'schedule_cancel',
  Delete = 'schedule_delete',
}

const scheduleListInputSchema = z.strictObject({
  status: z.enum(scheduleStatuses).optional(),
  limit: listLimitSchema('schedules').optional(),
  cursor: listCursorSchema('schedule_list').optional(),
});

const scheduleMomentDescription = 'Written as an RFC3339 date-time carrying an offset, such as 2026-09-20T09:00:00+09:00.';

const scheduleKindDescription = 'once runs a single time at runAt, interval runs every intervalSecond, cron runs on cronExpression.';

const scheduleTaskInstructionDescription = 'What the agent should do each time the schedule fires, written so it can be acted on without the conversation it was asked in.';

const scheduleDescriptionSchema = z.string().describe('Short name the schedule is listed under. Omit to name it after the instruction.').optional();

const scheduleCadenceFields = {
  runAt: z.string().describe(`When a once schedule runs. ${scheduleMomentDescription}`).optional(),
  expiresAt: z.string().describe(`When the schedule stops running. ${scheduleMomentDescription} It must be in the future.`).optional(),
  intervalSecond: z.int().min(1).describe('Seconds between the runs of an interval schedule, at least 1.').optional(),
  cronExpression: z.string().describe('Five-field cron expression for a cron schedule, read in timeZone.').optional(),
  timeZone: z.string().min(1).regex(/\S/).describe('IANA time zone the schedule is read in, such as Asia/Seoul. Omit for the company time zone.').optional(),
  maxRunCount: z.int().min(1).describe('How many times a finite schedule runs before it stops, at least 1.').optional(),
  repeatPolicy: z.enum(repeatPolicies).describe('Required for interval and cron: finite stops at expiresAt or maxRunCount, unbounded keeps running.').optional(),
};

const scheduleHintSchema = z.string().min(1).max(256).describe(
  'Identifies the schedule to act on: its exact schedule ID, or the exact CURRENT description of one of your own open schedules as schedule_list shows it. Never a new or intended description. Resolved server-side; if it does not uniquely resolve, the call fails with a candidates list to retry against.',
);

export const scheduleCreateInputSchema = z.strictObject({
  taskInstruction: z.string().min(1).regex(/\S/).describe(scheduleTaskInstructionDescription),
  description: scheduleDescriptionSchema,
  kind: z.enum(scheduleKinds).describe(scheduleKindDescription),
  ...scheduleCadenceFields,
});

const scheduleCreateInputIntentSchema = scheduleCreateInputSchema.partial();

const scheduleUpdateObjectSchema = z.strictObject({
  scheduleHint: scheduleHintSchema,
  taskInstruction: z.string().min(1).regex(/\S/).describe(`New instruction. ${scheduleTaskInstructionDescription}`).optional(),
  description: scheduleDescriptionSchema,
  kind: z.enum(scheduleKinds).describe(`New cadence. ${scheduleKindDescription}`).optional(),
  ...scheduleCadenceFields,
});

const scheduleMutableFieldNames = Object.keys(scheduleUpdateObjectSchema.shape).filter(name => name !== 'scheduleHint');

function hasScheduleMutation(document: object): boolean {
  return scheduleMutableFieldNames.some(name => Object.hasOwn(document, name));
}

export const scheduleUpdateInputSchema = scheduleUpdateObjectSchema
  .refine(hasScheduleMutation, 'At least one schedule field must be updated.')
  .meta({ minProperties: 2 });

export const scheduleUpdateInputIntentSchema = scheduleUpdateObjectSchema.omit({ scheduleHint: true });

export const scheduleCancelInputSchema = z.strictObject({
  scheduleHints: z.array(z.string().min(1).max(256))
    .min(1)
    .meta({ uniqueItems: true })
    .describe('The schedules to cancel. Each one is an exact schedule ID, or the exact CURRENT description of one of your own schedules as schedule_list shows it, never a new or intended description. Every hint resolves before anything is cancelled, and a hint that does not uniquely resolve fails the call with a candidates list to retry against.'),
});

export const scheduleCancelInputIntentSchema = z.strictObject({});

const scheduleDeleteInputSchema = z.strictObject({
  scheduleHints: z.array(z.string().min(1).max(256))
    .min(1)
    .meta({ uniqueItems: true })
    .describe('The schedules to delete, open or closed. Each one is an exact schedule ID, or the exact current description of one of your own schedules as schedule_list shows it. Every hint resolves before anything is deleted, and a hint that does not uniquely resolve fails the call with a candidates list to retry against.'),
});

const scheduleDeleteResultSchema = z.strictObject({
  scheduleIDs: changedIdentitiesSchema('The schedules that were deleted.'),
  deleted: z.array(z.strictObject({
    scheduleID: z.string().min(1),
    description: z.string(),
  })),
});

export const scheduleMutationResultSchema = z.strictObject({
  scheduleID: z.string().min(1),
  description: z.string(),
  taskInstruction: z.string().min(1).regex(/\S/),
  timeZone: z.string().min(1).regex(/\S/),
  kind: z.enum(scheduleKinds),
  runAt: z.string().meta({ format: 'date-time' }).optional(),
  intervalSecond: z.int().min(1).optional(),
  cronExpression: z.string().optional(),
  maxRunCount: z.int().min(1).optional(),
  expiresAt: z.string().meta({ format: 'date-time' }).optional(),
  nextRunAt: z.string().meta({ format: 'date-time' }),
  conversationID: z.string(),
  replyTargetID: z.string(),
  agentProfileName: z.string(),
});

export const scheduleCancelResultSchema = z.strictObject({
  scheduleIDs: changedIdentitiesSchema('The schedules that were cancelled.'),
  cancelled: z.array(z.strictObject({
    scheduleID: z.string().min(1),
    description: z.string(),
  })),
});

const scheduleListResultSchema = z.strictObject({
  schedules: z.array(listedScheduleSchema),
  totalCount: listTotalCountSchema('schedules'),
  nextCursor: listNextCursorSchema('schedules').optional(),
});

const scheduleToolDefinitions: CapabilityToolDefinition[] = [
  {
    name: ScheduleToolName.List,
    namespace: 'schedule',
    answeredBy: CapabilityAnsweredBy.Company,
    privacyClass: 'workspace_schedule',
    policyResource: 'tool:schedule_list',
    description: 'List scheduled tasks created by the current requester, newest first. Filter by active, failed, or expired status. Use it to answer what reminders or recurring tasks are scheduled. A nextCursor means more schedules remain; read them before concluding a schedule does not exist.',
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Low,
    inputSchema: scheduleListInputSchema,
    result: { schema: scheduleListResultSchema, effects: [] },
    sideEffect: CapabilitySideEffect.Read,
  },
  {
    name: ScheduleToolName.Create,
    namespace: 'schedule',
    answeredBy: CapabilityAnsweredBy.Company,
    privacyClass: 'workspace_schedule',
    policyResource: 'tool:schedule_create',
    description: 'Schedule a reminder or a recurring alert: work the agent does later, once at a time you name or on a repeat. It arrives in the conversation it was asked in, or in the direct conversation with the agent when it was asked in none. The requester approves it once when it is created, and its runs then do what the instruction says without asking again, so the instruction names everything they will do. Use schedule_update to change one that already exists.',
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Medium,
    inputSchema: scheduleCreateInputSchema,
    inputIntentSchema: scheduleCreateInputIntentSchema,
    result: {
      schema: scheduleMutationResultSchema,
      effects: [{
        objectType: 'schedule',
        effect: ResourceMutationEffect.Created,
        resultField: 'scheduleID',
        effectIdentity: ResourceEffectIdentity.ID,
      }],
    },
    sideEffect: CapabilitySideEffect.WorkspaceWrite,
    approval: approvedWhenScheduled,
    approvalQuotedField: 'taskInstruction',
    completionEvidence: { mode: 'success', action: 'write_schedule', targetKind: 'schedule' },
  },
  {
    name: ScheduleToolName.Update,
    namespace: 'schedule',
    answeredBy: CapabilityAnsweredBy.Company,
    privacyClass: 'workspace_schedule',
    policyResource: 'tool:schedule_update',
    description: 'Change explicit fields on a reminder or recurring alert the requester set up, including how often it repeats and when it next arrives. Use schedule_list first when neither the schedule ID nor its current description is known. At least one field to change is required.',
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Medium,
    inputSchema: scheduleUpdateInputSchema,
    inputIntentSchema: scheduleUpdateInputIntentSchema,
    result: {
      schema: scheduleMutationResultSchema,
      effects: [{
        objectType: 'schedule',
        effect: ResourceMutationEffect.Updated,
        resultField: 'scheduleID',
        effectIdentity: ResourceEffectIdentity.ID,
      }],
    },
    sideEffect: CapabilitySideEffect.WorkspaceWrite,
    approval: approvedWhenScheduled,
    approvalQuotedField: 'taskInstruction',
    completionEvidence: { mode: 'success', action: 'write_schedule', targetKind: 'schedule' },
  },
  {
    name: ScheduleToolName.Cancel,
    namespace: 'schedule',
    answeredBy: CapabilityAnsweredBy.Company,
    privacyClass: 'workspace_schedule',
    policyResource: 'tool:schedule_cancel',
    description: 'Stop a reminder or recurring alert the requester set up, so it stops arriving. Use schedule_list first when neither the schedule IDs nor their current descriptions are known. A cancelled schedule never runs again; schedule_create makes a new one. Silencing a whole category of notice instead is notification_settings_set\'s.',
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Medium,
    inputSchema: scheduleCancelInputSchema,
    inputIntentSchema: scheduleCancelInputIntentSchema,
    result: {
      schema: scheduleCancelResultSchema,
      effects: [{
        objectType: 'schedule',
        effect: ResourceMutationEffect.Deleted,
        resultField: 'scheduleIDs',
        effectIdentity: ResourceEffectIdentity.ID,
      }],
    },
    sideEffect: CapabilitySideEffect.WorkspaceWrite,
    completionEvidence: { mode: 'success', action: 'write_schedule', targetKind: 'schedule' },
  },
  {
    modelVisibility: CapabilityModelVisibility.Hidden,
    name: ScheduleToolName.Delete,
    namespace: 'schedule',
    answeredBy: CapabilityAnsweredBy.Company,
    privacyClass: 'workspace_schedule',
    policyResource: 'tool:schedule_delete',
    description: "Delete schedules the requester set up, so that they stop and leave schedule_list. It cannot be undone. schedule_cancel stops one and keeps it on the list.",
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Medium,
    inputSchema: scheduleDeleteInputSchema,
    inputIntentSchema: scheduleCancelInputIntentSchema,
    result: {
      schema: scheduleDeleteResultSchema,
      effects: [{
        objectType: 'schedule',
        effect: ResourceMutationEffect.Deleted,
        resultField: 'scheduleIDs',
        effectIdentity: ResourceEffectIdentity.ID,
      }],
    },
    sideEffect: CapabilitySideEffect.Destructive,
  },
];

const workspaceTaskSizeSchema = z.enum(WorkspaceTaskSize);

const taskSizeDescription = [
  'Choose a fixed effort size using the workspace rubric below and your judgment about the work. Estimate it even when the user gives no size; preserve an explicitly requested size. A deadline span is not effort. Calendar events use event_add, which calculates size from their duration.',
  ...taskSizes('en').map((size) => `${size.name}: ${size.developmentExample}; ${size.otherExample}; ${size.note}.`),
].join('\n');

const labelsTheRecordDecides = "Omit it otherwise: the record decides the business, type and size a new task leaves out, from the company's own definitions.";

const workspaceTaskStatusSchema = z.enum(WorkspaceTaskStatus);

const taskParticipantSchema = z.strictObject({
  personID: z.string().optional(),
  displayName: z.string().optional(),
  email: z.string().optional(),
  mention: z.string().optional(),
});

const crmOrganizationHintDescription =
  'Names the organization this work is for, as a crm_organization_list result shows it, or its exact organization ID. Omit for work that is about nobody outside the company.';
const crmOpportunityHintDescription =
  'Names the deal this work belongs to, as a crm_opportunity_list result shows it, or its exact opportunity ID. The deal already says which organization it is with.';

export const taskResultSchema = z.strictObject({
  taskID: resourceIDSchema,
  parentTaskID: z.string().optional(),
  organizationID: z.string().optional(),
  opportunityID: z.string().optional(),
  requesterID: z.string().optional(),
  requesterName: z.string().optional(),
  createdAt: z.string().optional(),
  ownerID: z.string().optional(),
  ownerName: z.string().optional(),
  participantIDs: z.array(z.string()).optional(),
  participantNames: z.array(z.string()).optional(),
  participantPresentations: z.array(taskParticipantSchema).optional(),
  business: z.string().optional(),
  type: z.string().optional(),
  content: z.string().optional(),
  size: z.string().optional(),
  status: z.string().optional(),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  weekCode: z.string().optional(),
  canDelete: z.boolean().optional(),
  canUpdate: z.boolean().optional(),
});

const taskAddResultSchema = taskResultSchema.extend({
  children: z.array(taskResultSchema).describe('The tasks added under this one from childTitles, in the order given.').optional(),
});

const taskNoteDescription =
  "What the user said about the work beyond its title, in their own words: background, conditions, links. Never a restatement of the title, and never details the user did not give.";

const parentTaskHintDescription =
  'The task this one belongs under: its exact task ID or its exact CURRENT title as it appears in a task_list result. Never a new or intended title. Omit for work that stands on its own.';

const taskTitleDescription =
  "Short noun phrase that says at a glance what the work is, in the user's language. Keep the user's exact title when they give one, except for what another field holds, such as a status, due date, person or list of parts written beside it: 'Quarterly report (done)' is titled 'Quarterly report'. Otherwise write one rather than reusing their sentence.";

export const taskAddInputSchema = z.strictObject({
  title: z.string().describe(taskTitleDescription),
  note: z.string().describe(`${taskNoteDescription} Omit when they gave none.`).optional(),
  size: workspaceTaskSizeSchema
    .describe(`Only a size the user names. ${labelsTheRecordDecides}`)
    .optional(),
  status: z.enum(WorkspaceTaskInitialStatus)
    .describe('Initial task status. Defaults to planned. Work whose participants leave out the requester is added as requested, with the requester as the one who asked; only an administrator may add it in another status.')
    .optional(),
  business: z.string()
    .describe("The company business this work is for, from registeredLabels.businesses in a task_list result, whenever the conversation or the work itself shows which one. Omit it only when that is unknown: the record then decides it from the company's own definitions.")
    .optional(),
  type: z.string()
    .describe(`Only a type the user names. ${labelsTheRecordDecides}`)
    .optional(),
  startsAt: z.string().describe(`When the work starts. ${momentDescription} Resolve relative dates from the current date. Omit when the user did not specify one.`).optional(),
  endsAt: z.string().describe(`When the work is due. ${momentDescription} Resolve relative dates from the current date. Omit when the user did not specify one.`).optional(),
  participantPersonHints: z.array(z.string())
    .describe(`${describePersonHints('The people the task belongs to')} Omit it when the work is the requester\u2019s own, which is the usual case; the name the requester used to address you is not a participant.`)
    .optional(),
  parentTaskHint: z.string().max(256).describe(parentTaskHintDescription).optional(),
  childTitles: z.array(z.string())
    .describe('The parts of this work, when the user names them: each is added as a task of its own under this one, with the same business, type, status, dates and people. Write each as a short title. Never make up parts nobody named.')
    .optional(),
  childTaskHints: z.array(z.string())
    .describe('Existing tasks to move under the new task, each an exact task ID or exact CURRENT title from a task_list result. Every one of them must stand on its own already; when any cannot move, the new task is not added either.')
    .optional(),
  organizationHint: z.string().max(256).describe(crmOrganizationHintDescription).optional(),
  opportunityHint: z.string().max(256).describe(crmOpportunityHintDescription).optional(),
});

export const taskAddInputIntentSchema = taskAddInputSchema.partial();

export const taskDraftGetToolName = 'task_draft_get';

const taskDraftGetInputSchema = z.strictObject({
  note: z.string().min(1).regex(/\S/).describe('What a person wrote about the work they want added, as they wrote it. It may describe one task or several.'),
});

const taskDraftGetResultSchema = z.strictObject({
  tasks: z.array(taskAddInputSchema.omit({ note: true })).describe('One task_add input for each piece of work the note describes, in the order the note gives them. Empty when the note describes no work.'),
});

export const taskListInputSchema = z.strictObject({
  query: z.string()
    .describe("Free-text keyword filter matched against task titles and notes, e.g. 'budget'. Do not put dates, week codes, or person names here — use the dedicated fields instead.")
    .optional(),
  personHints: z.array(z.string()).describe(personHintsDescription('tasks')).optional(),
  scope: z.enum(WorkspaceTaskScope).describe(whoseScopeDescription('tasks')).optional(),
  weekFrom: z.number()
    .describe('Start of the week range as an offset from this week: 0 this week, -1 last week, 1 next week. Omit both weekFrom and weekTo to list the current week; widen the range for other periods.')
    .optional(),
  weekTo: z.number().describe('End of the week range as an offset from this week. Omit both weekFrom and weekTo to list the current week.').optional(),
  status: z.enum(WorkspaceTaskStatus)
    .describe('Filter by task status. Omit the field to return every status.')
    .optional(),
  organizationHint: z.string().max(256).describe(`Only the work for one organization. ${crmOrganizationHintDescription}`).optional(),
  opportunityHint: z.string().max(256).describe(`Only the work on one deal. ${crmOpportunityHintDescription}`).optional(),
  everyWeek: z.boolean()
    .describe('Every week there is, ignoring weekFrom and weekTo. Use it to search the whole history or to total work across all time.')
    .optional(),
  limit: listLimitSchema('tasks').optional(),
  cursor: listCursorSchema('task_list or task_board_get').optional(),
});

const taskHintSchema = z.string().min(1).max(256).describe(
  'Identifies the existing task to act on: its exact task ID or its exact CURRENT title as it appears in a task_list result. Never a new or intended title. Resolved server-side to the canonical task; if it does not uniquely resolve, the call fails with a candidates list of the matching tasks to retry against.',
);

const taskUpdateObjectSchema = z.strictObject({
  taskHint: taskHintSchema,
  title: z.string().describe(`${taskTitleDescription} Omit to keep the current title.`).optional(),
  note: z.string().describe(`${taskNoteDescription} Replaces the whole current note. Omit to keep it; an empty string clears it.`).optional(),
  status: workspaceTaskStatusSchema.describe('New task status.').optional(),
  size: workspaceTaskSizeSchema.describe(taskSizeDescription).optional(),
  business: z.string().describe('Business label, taken from registeredLabels.businesses in a task_list result.').optional(),
  type: z.string().describe(`${taskTypeDescription} Omit to preserve the current type; an empty string clears it.`).optional(),
  startsAt: z.string().describe(`When the work starts. ${momentDescription} An empty string takes the date off.`).optional(),
  endsAt: z.string().describe(`When the work is due. ${momentDescription} An empty string takes the date off.`).optional(),
  participantPersonHints: z.array(z.string())
    .describe(`${describePersonHints('Everyone taking part, replacing the current participants')} Send the whole set, not just additions.`)
    .optional(),
  parentTaskHint: z.string().max(256).describe(`${parentTaskHintDescription} An empty string takes it out from under the task it was under.`).optional(),
  childTaskHints: z.array(z.string())
    .describe('Tasks to move under taskHint, each an exact task ID or exact CURRENT title from a task_list result. Every one of them must stand on its own already; the whole set moves or none of it does.')
    .optional(),
  completeChildren: z.boolean()
    .describe('true completes every unfinished task under this one in the same write; the task itself must end up completed. Without it, completing a task leaves the work under it as it is.')
    .optional(),
  organizationHint: z.string().max(256).describe(`${crmOrganizationHintDescription} An empty string takes the work off the organization it was for.`).optional(),
  opportunityHint: z.string().max(256).describe(`${crmOpportunityHintDescription} An empty string takes the work off the deal it belonged to.`).optional(),
});

export const taskUpdateInputSchema = taskUpdateObjectSchema
  .refine(hasMutationField, 'At least one task field must be updated.')
  .meta({ minProperties: 2 });

export const taskUpdateInputIntentSchema = taskUpdateObjectSchema.omit({ taskHint: true });

export const taskDeleteInputSchema = z.strictObject({
  taskHint: taskHintSchema,
});

export const taskGetInputSchema = z.strictObject({
  taskHint: taskHintSchema,
});

export const taskGetResultSchema = taskResultSchema.extend({
  note: z.string().optional(),
});

export const taskRelationshipGetInputSchema = z.strictObject({
  taskHint: taskHintSchema,
});

export const taskRelationshipGetResultSchema = z.strictObject({
  taskID: z.string(),
  parent: taskResultSchema.optional().describe('The task this one sits under, when it has one.'),
  children: z.array(taskResultSchema).describe('The tasks that sit under this one, oldest first.'),
});

export const taskDeleteInputIntentSchema = z.strictObject({});

export const taskListResultSchema = z.strictObject({
  tasks: z.array(taskResultSchema),
  count: z.number().int().describe('How many tasks this page holds.'),
  totalCount: listTotalCountSchema('tasks'),
  unfinishedCount: z.number().int().describe('Number of unfinished tasks among all matching rows across every page.'),
  nextCursor: listNextCursorSchema('tasks').optional(),
  scope: z.string(),
  weekFrom: z.number().int().optional(),
  weekTo: z.number().int().optional(),
  statusFilter: z.string().optional(),
  ownerID: z.string().optional(),
  registeredLabels: taskLabelVocabularySchema,
});

export const taskBoardInputSchema = taskListInputSchema.omit({ everyWeek: true, weekFrom: true, weekTo: true }).extend({
  boardWeek: z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
    .describe('Monday of the displayed board week as YYYY-MM-DD. Includes carry-over work according to the board status rules.'),
});

export const taskPeriodListInputSchema = taskListInputSchema.omit({ everyWeek: true, weekFrom: true, weekTo: true }).extend({
  fromDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe('First day of the period as YYYY-MM-DD.'),
  toDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe('Last day of the period as YYYY-MM-DD.'),
});

export const taskPeriodListResultSchema = taskListResultSchema.extend({
  childProgress: z.array(z.strictObject({
    parentTaskID: z.string(), completed: z.number().int(), total: z.number().int(), percent: z.number().int(),
  })),
});

export const taskBoardResultSchema = taskListResultSchema.extend({
  boardWeek: z.string(),
  childProgress: z.array(z.strictObject({
    parentTaskID: z.string(), completed: z.number().int(), total: z.number().int(), percent: z.number().int(),
  })),
});

export const taskDeleteResultSchema = z.strictObject({
  taskID: resourceIDSchema,
  deleted: z.literal(true),
});

const calendarParticipantResultSchema = z.strictObject({
  personID: z.string().optional(),
  name: z.string(),
  email: z.string().optional(),
});

export const calendarEventResultSchema = z.strictObject({
  eventID: resourceIDSchema,
  title: z.string(),
  note: z.string(),
  location: z.string(),
  startsAt: z.string(),
  endsAt: z.string(),
  isWholeDay: z.boolean(),
  isOpenToCompany: z.literal(true).describe('Present only when the event is open to the whole company, which names no attendees.').optional(),
  participants: z.array(calendarParticipantResultSchema),
  notifyMinutesBefore: z.number().int().optional(),
  updatedAt: z.string(),
});

const calendarMutableFields = {
  title: z.string().describe('New event title.').optional(),
  note: z.string().describe('New event notes or agenda. Use an empty string to clear them.').optional(),
  location: z.string().describe('New physical or virtual location. Use an empty string to clear it.').optional(),
  startsAt: z.string().describe(`New event start. ${momentDescription}`).optional(),
  endsAt: z.string().describe(`New event end. ${momentDescription}`).optional(),
  isWholeDay: z.boolean().describe('Whether the event takes the whole day.').optional(),
  participantPersonHints: z.array(z.string())
    .describe(`${describePersonHints('Everyone attending, replacing the current attendees')} Send the whole set, not just additions.`)
    .optional(),
  everyoneAttends: z.boolean()
    .describe('Set true when the event is open to the whole company, which leaves it with no attendee list. Leave it out when named people attend, or when nobody is named and the event is the requester\u2019s own.')
    .optional(),
  notifyMinutesBefore: z.number().int().min(0).describe('Minutes before the start to notify attendees. 0 leaves the event with no reminder.').optional(),
};

export const calendarAddInputSchema = z.strictObject({
  title: z.string().describe('Event title shown in the calendar.'),
  note: z.string().describe('Optional event notes or agenda visible to attendees.').optional(),
  location: z.string().describe('Optional physical or virtual location.').optional(),
  startsAt: z.string().describe(`Event start. ${momentDescription}`),
  endsAt: z.string().describe(`Event end. ${momentDescription} It must be after startsAt.`),
  startWeekday: weekdaySchema.describe(startWeekdayDescription).optional(),
  endWeekday: weekdaySchema.describe(endWeekdayDescription).optional(),
  isWholeDay: z.boolean().describe('Set true for an event that takes the whole day.').optional(),
  participantPersonHints: z.array(z.string())
    .describe(`${describePersonHints('The people attending')} Naming nobody makes the event the requester\u2019s own.`)
    .optional(),
  everyoneAttends: z.boolean()
    .describe('Set true when the event is open to the whole company, which leaves it with no attendee list. Leave it out when named people attend, or when nobody is named and the event is the requester\u2019s own.')
    .optional(),
  notifyMinutesBefore: z.number().int().min(0).describe('Minutes before the start to notify attendees. 0 leaves the event with no reminder.').optional(),
});

export const calendarAddInputIntentSchema = calendarAddInputSchema.partial();

const calendarMutableFieldNames = Object.keys(calendarMutableFields);

function hasCalendarMutation(document: object): boolean {
  return calendarMutableFieldNames.some(name => Object.hasOwn(document, name));
}

function calendarExpectedUpdatedAtSchema(action: 'update' | 'deletion') {
  return z.string()
    .describe(`The updatedAt the caller last read; the ${action} is refused when the event has changed since.`)
    .optional();
}

export const calendarListInputSchema = z.strictObject({
  startsAt: z.string().describe(`Inclusive start of the window. ${momentDescription}`).optional(),
  endsAt: z.string().describe(`Exclusive end of the window. ${momentDescription}`).optional(),
  weekFrom: z.number().int()
    .describe('Start of the week range as an offset from this week: 0 this week, -1 last week, 1 next week. Use instead of startsAt and endsAt when the user speaks in weeks.')
    .optional(),
  weekTo: z.number().int().describe('End of the week range as an offset from this week.').optional(),
  query: z.string().describe('Optional free-text filter matched against event titles, notes, and locations.').optional(),
  personHints: z.array(z.string()).describe(personHintsDescription('calendar entries')).optional(),
  scope: z.enum(WorkspaceTaskScope).describe(whoseScopeDescription('calendar entries')).optional(),
  limit: listLimitSchema('entries').optional(),
  cursor: listCursorSchema('event_list').optional(),
});

const calendarEventHintSchema = z.string().min(1).max(256).describe(
  'Identifies the existing calendar event to act on: its exact event ID or its exact CURRENT title as it appears in a event_list result. Never a new or intended title. Resolved server-side; if it does not uniquely resolve, the call fails with a candidates list of matching events.',
);

const calendarUpdateObjectSchema = z.strictObject({
  eventHint: calendarEventHintSchema,
  expectedUpdatedAt: calendarExpectedUpdatedAtSchema('update'),
  startWeekday: weekdaySchema.describe(startWeekdayDescription).optional(),
  endWeekday: weekdaySchema.describe(endWeekdayDescription).optional(),
  ...calendarMutableFields,
});

export const calendarUpdateInputSchema = calendarUpdateObjectSchema
  .refine(hasCalendarMutation, 'At least one calendar event field must be updated.')
  .meta({ minProperties: 2 });

export const calendarUpdateInputIntentSchema = calendarUpdateObjectSchema.omit({
  eventHint: true,
  expectedUpdatedAt: true,
});

export const calendarDeleteInputSchema = z.strictObject({
  eventHint: calendarEventHintSchema,
  expectedUpdatedAt: calendarExpectedUpdatedAtSchema('deletion'),
});

export const calendarDeleteInputIntentSchema = z.strictObject({});

export const calendarEntryResultSchema = calendarEventResultSchema.extend({
  source: z.enum(CalendarEntrySource),
  readOnly: z.boolean(),
});

export const calendarListResultSchema = z.strictObject({
  events: z.array(calendarEntryResultSchema),
  totalCount: listTotalCountSchema('entries'),
  nextCursor: listNextCursorSchema('entries').optional(),
});

export const calendarDeleteResultSchema = z.strictObject({
  eventID: resourceIDSchema,
  deleted: z.literal(true),
});

const uniqueResourceIDArraySchema = z.array(resourceIDSchema)
  .min(1)
  .max(50)
  .refine(values => new Set(values).size === values.length, 'Resource identities must be unique.')
  .meta({ uniqueItems: true });

const uniqueMessageIDArraySchema = z.array(resourceIDSchema)
  .min(1)
  .max(25)
  .refine(values => new Set(values).size === values.length, 'Message identities must be unique.')
  .meta({ uniqueItems: true });

export const messageContextInputSchema = z.strictObject({});

export const messageSearchInputSchema = z.strictObject({
  messageIDs: uniqueMessageIDArraySchema.describe('Exact message IDs to read in full instead of searching, wherever they are. Use this before rewriting a long message.').optional(),
  scope: z.enum(MessageSearchScope)
    .describe('Where to search. Current conversation scopes use the channel or thread this request is running in. directMessage is the requester\'s direct conversation with the agent, or with personHint theirs with that person.')
    .optional(),
  channelName: z.string().describe('Exact channel name as the messenger shows it.').optional(),
  channelID: resourceIDSchema.describe('Exact channel ID from message_context or a prior result.').optional(),
  personHint: z.string().describe(describePersonHint('The direct-message counterpart')).optional(),
  authoredBy: z.enum(MessageAuthor).describe('Message author filter. Defaults to anyone.').optional(),
  threadMessageID: resourceIDSchema.describe('Any message of the one thread to read or search. It names the conversation by itself, so give no channel and no person with it.').optional(),
  threadRootsOnly: z.boolean().describe('true lists only the messages that start threads, each with its reply count and its last reply. Takes no queries.').optional(),
  changedSince: z.string().describe('An RFC 3339 time, such as readAt of an earlier result. Answers only what was posted, edited or reacted to since then, and names what was deleted in withdrawnMessageIDs.').optional(),
  queries: z.array(z.string().min(1)).describe('Keyword queries matched against message content. Omit to read the messages as they come.').optional(),
  limit: z.number().int().min(1).max(25).describe('Maximum messages to return. Defaults to 20.').optional(),
  cursor: z.string().describe('nextCursor from a previous message_search result, to read what that page did not hold. Repeat every other field as it was.').optional(),
});

const messageSendObjectSchema = z.strictObject({
  targetType: z.enum(MessageTargetType).describe('Destination for the new message.'),
  message: z.string().describe('The text of the message. May be empty only when attachments names a file.'),
  channelName: z.string().describe('Exact channel name as the messenger shows it.').optional(),
  channelID: resourceIDSchema.describe('Exact channel ID from message_context or a prior result.').optional(),
  personHint: z.string().describe(`${describePersonHint('The one direct-message recipient')} Omit for the requester's own direct conversation with the agent.`).optional(),
  personHints: z.array(z.string().min(1)).max(50).describe(describePersonHints('Direct-message recipients for one fan-out send')).optional(),
  replyToMessageID: resourceIDSchema.describe('Exact message ID from message_search, in the conversation targetType channel or directMessage names. The message joins the thread of that one instead of starting its own. A follow-up on earlier work, or the answer to a question waiting in a thread, goes this way.').optional(),
  attachments: attachmentsSchema.describe(`Files to send with the message, each named ${attachedFileNaming}. Use this to deliver an original file, such as an inbound image, to the target.`).optional(),
  mentionHints: z.array(z.string().min(1)).max(50).describe(`${describePersonHints('People in the channel to notify')} Write @name in message too, which alone notifies nobody. agent calls the assistant into the channel, with sender requester.`).optional(),
  isEveryoneMentioned: z.boolean().describe('Notify everyone in the channel, as @everyone does.').optional(),
  sendID: z.string().trim().min(1).max(200).describe('An ID of your own for this send. The same call repeated with it within a day answers the message already sent and sends nothing.').optional(),
  reason: z.string().describe('Reason shown to the approver.').optional(),
  sender: z.enum(MessageSender).describe("Whose name the message goes out under. Omit it for the usual: the agent's name in a channel or the current conversation, the requester's own name in a direct message to a person. requester posts to a channel (targetType channel or currentChannel) under the requester's own name. agent sends a direct message to a person under the agent's name, only when the requester says it should come from the agent; being asked to send a message is not that, so omit sender.").optional(),
});

export const messageSendInputSchema = messageSendObjectSchema
  .refine(hasMessageOrAttachment, 'Message must contain a non-whitespace character unless attachments names a file.');

export const messageSendInputIntentSchema = messageSendObjectSchema.partial();

const messageUpdateObjectSchema = z.strictObject({
  messageID: resourceIDSchema.describe('Exact message ID from message_search or message.send.'),
  oldText: z.string().min(1).regex(/\S/, 'oldText must contain a non-whitespace character.').describe('Exact text as it currently appears in that message, copied verbatim from a message_search preview or from the message you sent. Must occur exactly once in the message. Quote only the span that changes, never the whole message.').optional(),
  newText: z.string().describe('Text that replaces oldText. Empty string removes the span.').optional(),
  text: z.string().min(1).regex(/\S/, 'text must contain a non-whitespace character.').describe('The whole new text of the message, replacing everything it said. Give this instead of oldText and newText when the message is rewritten rather than corrected in one place.').optional(),
  attachments: attachmentsSchema.describe(`Files to add to the edited message, each named ${attachedFileNaming}. Use this to add an original file, such as an inbound image, to a message already sent. The message keeps its text when no oldText is given.`).optional(),
  mentionHints: z.array(z.string().min(1)).max(50).describe('Who the message notifies from now on, named as in message_send. Omit this and isEveryoneMentioned to keep whom it mentions; either one replaces both, and an empty list mentions nobody.').optional(),
  isEveryoneMentioned: z.boolean().describe('Notify everyone in the channel.').optional(),
});

export const messageUpdateInputSchema = messageUpdateObjectSchema
  .refine(hasPairedMessageEdit, 'oldText and newText must be given together.')
  .refine(hasOneMessageEdit, 'Give text, or oldText with newText, not both.')
  .refine(hasMutationField, 'At least one message field must be updated.')
  .meta({ minProperties: 2 });

export const messageUpdateInputIntentSchema = messageUpdateObjectSchema.partial();

export const messageDeleteInputSchema = z.strictObject({
  messageIDs: uniqueMessageIDArraySchema.describe('Exact message IDs from message.search.'),
});

export const messageDeleteInputIntentSchema = messageDeleteInputSchema.partial();

export const messageQuestionAnswerInputSchema = z.strictObject({
  messageID: resourceIDSchema.describe('Exact message ID of the question, from message_search.'),
  optionHint: z.string().trim().min(1).describe('The key of the option to choose, or its label exactly as the question shows it.'),
  fields: z.array(z.strictObject({
    name: z.string().min(1).describe('The name of the field.'),
    values: z.array(z.string()).max(50).describe('One text, or every choice picked in a field that offers choices.'),
  })).max(50).describe('What the requester fills in on a question that has fields. A field left out keeps what the question shows.').optional(),
});

export const messageQuestionAnswerResultSchema = z.strictObject({
  messageID: resourceIDSchema.describe('The message that carries the answer.'),
  questionMessageID: resourceIDSchema,
  conversationID: resourceIDSchema,
  optionKey: z.string().min(1),
  optionLabel: z.string(),
});

export const messageAttachmentDownloadInputSchema = z.strictObject({
  messageID: resourceIDSchema.describe('Exact message ID from message_search.'),
  fileName: z.string().trim().min(1).describe('The exact name of one file in the message. Omit for every file in it.').optional(),
});

export const messageAttachmentDownloadResultSchema = z.strictObject({
  messageID: resourceIDSchema,
  attachments: z.array(downloadableFileResultSchema.extend(messageAttachmentSchema.pick({ contentType: true, digest: true }).shape)).min(1),
});

export const messageReactionInputSchema = z.strictObject({
  messageID: resourceIDSchema.describe('Exact message ID from message_search.'),
  emoji: z.string().min(1).regex(/^\S+$/, 'emoji is one name or one character.').describe('The emoji by name, such as +1, heart, tada or eyes, or the emoji character itself.'),
});

export const messageReactionResultSchema = z.strictObject({
  messageID: resourceIDSchema,
  emoji: z.string().min(1),
});

export const conversationVisibilityInputSchema = z.strictObject({
  personHint: z.string().min(1).describe(describePersonHint('The one other person in the requester\'s direct conversation')),
});

export const conversationVisibilityResultSchema = z.strictObject({
  conversationID: resourceIDSchema,
  isHidden: z.boolean(),
});

const messageSearchCandidateSchema = z.strictObject({
  messageID: resourceIDSchema,
  channelID: resourceIDSchema,
  rootMessageID: resourceIDSchema.optional(),
  userID: resourceIDSchema,
  authoredBy: z.enum(MessageAuthor),
  createdAt: z.number().int().nonnegative(),
  text: z.string().optional(),
  preview: z.string().optional(),
  ...messageDetailFields,
  editable: z.boolean().optional(),
  deletable: z.boolean().optional(),
  protectedReason: z.string().optional(),
});

export const messageContextResultSchema = z.strictObject({
  platform: z.string().min(1),
  conversationID: z.string(),
  conversationType: z.string(),
  channelID: z.string(),
  channelName: z.string(),
  replyTargetID: z.string(),
  rootMessageID: z.string(),
  currentMessageID: z.string(),
  requesterPersonID: z.string(),
  requesterPlatformUserID: z.string(),
  botUserID: resourceIDSchema,
  botUsername: z.string().min(1),
});

export const messageSearchResultSchema = z.strictObject({
  scope: z.enum(MessageSearchScope),
  queries: z.array(z.string()),
  authoredBy: z.enum(MessageAuthor),
  messageIDs: z.array(resourceIDSchema),
  candidates: z.array(messageSearchCandidateSchema),
  nextCursor: z.string().optional(),
  hasMore: z.boolean(),
  readAt: z.string().describe('When the first page was read. Pass it as changedSince later to read only what changed after it; a message near that moment may come twice.').optional(),
  withdrawnMessageIDs: z.array(resourceIDSchema).describe('Messages deleted since changedSince.').optional(),
});

const messageDeliveryFailureSchema = z.strictObject({
  personID: z.string().optional(),
  name: z.string().optional(),
  messageID: z.string().optional(),
  errorCode: z.string().min(1),
  message: z.string().min(1),
});

export const messageSendResultSchema = z.strictObject({
  messageIDs: uniqueResourceIDArraySchema,
  deliveryStatus: z.literal(MessageDeliveryStatus.Sent),
  failures: z.array(messageDeliveryFailureSchema).optional(),
});

export const messageUpdateResultSchema = z.strictObject({
  messageID: resourceIDSchema,
  deliveryStatus: z.literal(MessageDeliveryStatus.Updated),
  messageUpdated: z.boolean(),
});

export const messageDeleteResultSchema = z.strictObject({
  messageIDs: uniqueResourceIDArraySchema,
  deliveryStatus: z.literal(MessageDeliveryStatus.Deleted),
  failures: z.array(messageDeliveryFailureSchema).optional(),
});

export const documentReadInputSchema = z.strictObject({
  path: resourceIDSchema.describe('Exact absolute /workspace path of the document to read.'),
  maxPages: z.number().int().min(1).max(500).describe('Maximum PDF pages to extract. Omit for the runtime default.').optional(),
  maxOutputBytes: z.number().int().min(1024).max(1000000).describe('Maximum Markdown bytes to return. Omit for the runtime default.').optional(),
});

export const documentReadResultSchema = z.strictObject({
  status: z.literal('ok'),
  path: resourceIDSchema,
  format: z.literal('markdown'),
  content: z.string(),
  warnings: z.array(z.string()),
  truncated: z.boolean(),
  backend: z.string().optional(),
  model: z.string().optional(),
});

const imageReadAttachmentSchema = z.strictObject({
  devicePath: resourceIDSchema,
  filename: resourceIDSchema,
  contentType: resourceIDSchema,
  sizeBytes: z.number().int().nonnegative(),
  contentBase64: z.string().min(1),
});

export const imageReadInputSchema = z.strictObject({
  path: resourceIDSchema.describe('Exact absolute /workspace path of the image to read.'),
});

export const imageReadResultSchema = z.strictObject({
  status: z.literal('ok'),
  path: resourceIDSchema,
  attachments: z.array(imageReadAttachmentSchema).min(1),
});

const artifactReviewIssueSchema = z.strictObject({
  severity: z.enum(ArtifactIssueSeverity),
  category: z.enum(ArtifactIssueCategory),
  target: z.string(),
  message: z.string(),
  suggestedFix: z.string(),
});

export const artifactReviewInputSchema = z.strictObject({
  artifactKind: z.enum(ArtifactKind),
  intent: resourceIDSchema,
  rubric: resourceIDSchema,
  evidence: z.array(z.strictObject({
    role: resourceIDSchema,
    path: resourceIDSchema,
    mimeType: z.enum(ArtifactEvidenceMimeType),
    label: resourceIDSchema,
  })).min(1).max(8),
  expectedText: z.array(z.strictObject({
    target: resourceIDSchema,
    text: z.string(),
  })).optional(),
  previousIssues: z.array(artifactReviewIssueSchema).optional(),
});

export const artifactReviewResultSchema = z.strictObject({
  passed: z.boolean(),
  issues: z.array(artifactReviewIssueSchema),
  acceptedWarnings: z.array(z.string()),
  summary: z.string(),
});

export const webSearchInputSchema = z.strictObject({
  query: z.string().min(1).regex(/\S/, 'Search query must contain a non-whitespace character.'),
  location: z.string().optional(),
  language: z.string().optional(),
  limit: z.number().int().min(1).max(10).optional(),
  allowedDomains: z.array(z.string().min(1)).optional(),
  excludedDomains: z.array(z.string().min(1)).optional(),
});

const webSearchResultItemSchema = z.strictObject({
  title: z.string(),
  url: z.string(),
  snippet: z.string(),
  source: z.string().optional(),
});

export const webSearchResultSchema = z.strictObject({
  provider: z.string(),
  remoteLLMInvolved: z.boolean(),
  compatibility: z.string(),
  query: z.string(),
  answer: z.string(),
  results: z.array(webSearchResultItemSchema),
});

function hasMessageOrAttachment(document: { message: string; attachments?: string[] | undefined }): boolean {
  return /\S/.test(document.message) || (document.attachments?.length ?? 0) > 0;
}

function hasMutationField(document: object): boolean {
  return Object.keys(document).length > 1;
}

function hasPairedMessageEdit(document: { oldText?: string | undefined; newText?: string | undefined }): boolean {
  return (document.oldText === undefined) === (document.newText === undefined);
}

function hasOneMessageEdit(document: { oldText?: string | undefined; text?: string | undefined }): boolean {
  return document.oldText === undefined || document.text === undefined;
}

const taskToolDefinitions: CapabilityToolDefinition[] = [
  {
    name: 'task_add',
    namespace: 'task',
    answeredBy: CapabilityAnsweredBy.Record,
    privacyClass: 'workspace_task',
    policyResource: 'tool:task_add',
    description: 'Create a new workspace task with typed task fields. Never ask the user to classify it: send the business when you know it, and the record decides whatever business, type and size is left out from the company definitions. Use this to add a todo or assignment for the requester or another team member. Use task_update for existing work.',
    version: '9',
    estimatedLatency: CapabilityEstimatedLatency.Medium,
    inputSchema: taskAddInputSchema,
    inputIntentSchema: taskAddInputIntentSchema,
    result: {
      schema: taskAddResultSchema,
      effects: [{
        objectType: 'task',
        effect: ResourceMutationEffect.Created,
        resultField: 'taskID',
        effectIdentity: ResourceEffectIdentity.ID,
      }],
    },
    sideEffect: CapabilitySideEffect.WorkspaceWrite,
    completionEvidence: { mode: 'success', action: 'write_task', targetKind: 'task' },
  },
  {
    name: 'task_list',
    namespace: 'task',
    answeredBy: CapabilityAnsweredBy.Record,
    privacyClass: 'workspace_task',
    policyResource: 'tool:task_list',
    description: "List workspace tasks with optional filters. Use this to answer 'what tasks does X have', 'what is on my plate', or 'show incomplete items this week'. It reads the requester's own tasks unless personHints names other people or scope is all, most recently changed first. A nextCursor in the result means more tasks match than this page holds: read the next page before concluding that a task is not there.",
    version: '5',
    estimatedLatency: CapabilityEstimatedLatency.Low,
    inputSchema: taskListInputSchema,
    result: { schema: taskListResultSchema, effects: [] },
    sideEffect: CapabilitySideEffect.Read,
  },
  {
    name: 'task_get',
    namespace: 'task',
    answeredBy: CapabilityAnsweredBy.Record,
    privacyClass: 'workspace_task',
    policyResource: 'tool:task_get',
    description: 'Read one task whole, including its note: the details written under the title, which task_list and task_board_get leave out. Use it when the answer needs what a task says beyond its title.',
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Low,
    inputSchema: taskGetInputSchema,
    result: { schema: taskGetResultSchema, effects: [] },
    sideEffect: CapabilitySideEffect.Read,
  },
  {
    name: 'task_relationship_get',
    namespace: 'task',
    answeredBy: CapabilityAnsweredBy.Record,
    privacyClass: 'workspace_task',
    policyResource: 'tool:task_relationship_get',
    description: 'Get the relationship of one task: the task it sits under and the tasks under it, each answered as task_list answers a task.',
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Low,
    modelVisibility: CapabilityModelVisibility.Hidden,
    inputSchema: taskRelationshipGetInputSchema,
    result: { schema: taskRelationshipGetResultSchema, effects: [] },
    sideEffect: CapabilitySideEffect.Read,
  },
  {
    name: 'task_period_list',
    namespace: 'task',
    answeredBy: CapabilityAnsweredBy.Record,
    privacyClass: 'workspace_task',
    policyResource: 'tool:task_period_list',
    description: 'List the tasks whose dates overlap a period of days, from fromDate to toDate, with direct-child progress across all weeks. Uses the same person scope and read permissions as task_list. A nextCursor in the result means more tasks fall in the period than this page holds.',
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Low,
    modelVisibility: CapabilityModelVisibility.Hidden,
    inputSchema: taskPeriodListInputSchema,
    result: { schema: taskPeriodListResultSchema, effects: [] },
    sideEffect: CapabilitySideEffect.Read,
  },
  {
    name: 'task_board_get',
    namespace: 'task',
    answeredBy: CapabilityAnsweredBy.Record,
    privacyClass: 'workspace_task',
    policyResource: 'tool:task_board_get',
    description: 'Get one task board week: its visible cards, including undated and overdue carry-over work, with direct-child progress across all weeks. Counts describe this board selection; use task_list for complete history and reports. Uses the same person scope and read permissions as task_list. A nextCursor in the result means more cards match than this page holds: read the next page before concluding that a card is not on the board.',
    version: '2',
    estimatedLatency: CapabilityEstimatedLatency.Low,
    inputSchema: taskBoardInputSchema,
    result: { schema: taskBoardResultSchema, effects: [] },
    sideEffect: CapabilitySideEffect.Read,
  },
  {
    name: 'task_update',
    namespace: 'task',
    answeredBy: CapabilityAnsweredBy.Record,
    privacyClass: 'workspace_task',
    policyResource: 'tool:task_update',
    description: 'Update explicit fields on an existing task, including who takes part in it, when canUpdate in task_list says the caller may change it. Classification fields use registeredLabels from task_list: business is a workspace label, while organizationHint and opportunityHint link CRM records. Choose classification values from those labels and the work context when the requester delegates that judgment. taskHint is the exact task ID or exact task title from a task_list result, resolved server-side to the canonical task; use task_list first when neither is known. At least one mutable field is required.',
    version: '8',
    estimatedLatency: CapabilityEstimatedLatency.Medium,
    inputSchema: taskUpdateInputSchema,
    inputIntentSchema: taskUpdateInputIntentSchema,
    result: {
      schema: taskResultSchema,
      effects: [{
        objectType: 'task',
        effect: ResourceMutationEffect.Updated,
        resultField: 'taskID',
        effectIdentity: ResourceEffectIdentity.ID,
      }],
    },
    sideEffect: CapabilitySideEffect.WorkspaceWrite,
    completionEvidence: { mode: 'success', action: 'write_task', targetKind: 'task' },
  },
  {
    name: 'task_delete',
    namespace: 'task',
    answeredBy: CapabilityAnsweredBy.Record,
    privacyClass: 'workspace_task',
    policyResource: 'tool:task_delete',
    description: 'Permanently delete a task. taskHint is the exact task ID or exact task title from a task_list result, resolved server-side to the canonical task; use task_list first when neither is known. Only an admin, the member who asked for the task, or anyone taking part in it can delete it; task_list says so in canDelete. This action is irreversible.',
    version: '3',
    estimatedLatency: CapabilityEstimatedLatency.Medium,
    inputSchema: taskDeleteInputSchema,
    inputIntentSchema: taskDeleteInputIntentSchema,
    result: {
      schema: taskDeleteResultSchema,
      effects: [{
        objectType: 'task',
        effect: ResourceMutationEffect.Deleted,
        resultField: 'taskID',
        effectIdentity: ResourceEffectIdentity.ID,
      }],
    },
    sideEffect: CapabilitySideEffect.Destructive,
    completionEvidence: { mode: 'success', action: 'delete_task', targetKind: 'task' },
  },
  {
    name: 'task_vocabulary_set',
    namespace: 'task',
    answeredBy: CapabilityAnsweredBy.Record,
    privacyClass: 'workspace_task',
    policyResource: 'tool:task_vocabulary_set',
    description: 'Set the task vocabulary: the business and task type labels this company files work under, and what work each holds. Each list sent is written at once, so read registeredLabels from a task_list result first and send it back with what changes; a list left out is kept, and a label sent without a description keeps the one it has. A label renamed with renamedFrom takes its work and its description with it. A label a task still carries cannot be dropped. This is an administrator’s.',
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Medium,
    inputSchema: taskVocabularySetInputSchema,
    inputIntentSchema: taskVocabularySetInputIntentSchema,
    result: { schema: taskLabelVocabularySchema, effects: [{ objectType: 'task_vocabulary', effect: ResourceMutationEffect.Updated, effectIdentity: ResourceEffectIdentity.Singleton }] },
    sideEffect: CapabilitySideEffect.WorkspaceWrite,
    completionEvidence: { mode: 'success', action: 'write_task', targetKind: 'task_vocabulary' },
  },
  {
    name: taskLabelGetToolName,
    namespace: 'task',
    answeredBy: CapabilityAnsweredBy.Company,
    privacyClass: 'workspace_task',
    policyResource: `tool:${taskLabelGetToolName}`,
    description: "Get the business, type and size labels a new task should carry, decided by the company's model from the task's title and note against each label's description and the work people filed under it. A business or type is decided only when every label of that kind has a description; a label nothing clearly fits comes back as an empty string.",
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Medium,
    modelVisibility: CapabilityModelVisibility.Hidden,
    inputSchema: taskLabelGetInputSchema,
    result: { schema: taskLabelGetResultSchema, effects: [] },
    sideEffect: CapabilitySideEffect.Computation,
  },
  {
    name: taskDraftGetToolName,
    namespace: 'task',
    answeredBy: CapabilityAnsweredBy.Company,
    privacyClass: 'workspace_task',
    policyResource: `tool:${taskDraftGetToolName}`,
    description: "Get the task_add inputs a note describes, written by the company's model with task_add as the only tool it may call. Nothing is added: each input is meant for a task_add call of its own.",
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Medium,
    modelVisibility: CapabilityModelVisibility.Hidden,
    inputSchema: taskDraftGetInputSchema,
    result: { schema: taskDraftGetResultSchema, effects: [] },
    sideEffect: CapabilitySideEffect.Computation,
  },
];

export enum WorkspaceLeaveStatus {
  Requested = 'requested',
  Approved = 'approved',
  Rejected = 'rejected',
}

export enum WorkspaceDecision {
  Approved = 'approved',
  Rejected = 'rejected',
}

const leaveHintSchema = z.string().min(1).max(256).describe(
  'Identifies the leave to decide: its exact leave ID, or enough of the line leave_list shows for that row — the person, the kind, and the start date — to name exactly one. Resolved server-side; if it does not uniquely resolve, the call fails with a candidates list to retry against.',
);

export const leaveListInputSchema = z.strictObject({
  personHints: z.array(z.string()).describe(personHintsDescription('leave')).optional(),
  scope: z.enum(WorkspaceTaskScope).describe(whoseScopeDescription('leave')).optional(),
  from: z.string().describe(`Earliest day to include. ${momentDescription} Omit for no lower bound.`).optional(),
  to: z.string().describe(`Latest day to include. ${momentDescription} Omit for no upper bound.`).optional(),
  status: z.enum(WorkspaceLeaveStatus).describe('Filter by status. Omit the field to return every status.').optional(),
  limit: listLimitSchema('rows').optional(),
  cursor: listCursorSchema('leave_list').optional(),
});

export const leaveBalanceInputSchema = z.strictObject({
  personHints: z.array(z.string()).describe(personHintsDescription('leave balance')).optional(),
  scope: z.enum(WorkspaceTaskScope).describe(whoseScopeDescription('leave balances')).optional(),
  year: z.number().describe('The leave year to count against, named by the calendar year it opens in: with a March start, February 2026 is leave year 2025. Omit for the year the requester is in now.').optional(),
});

export const leaveRequestInputSchema = z.strictObject({
  personHint: z.string().describe(`${describePersonHint('The person the leave belongs to')} Only an administrator files leave for somebody else. Omit for the requester.`).optional(),
  kind: z.string().describe('The kind of leave, named as this company registers it. leave_list returns registeredKinds; a kind outside that list fails with the registered ones.'),
  startsAt: z.string().describe(`First day of the leave. ${momentDescription}`),
  endsAt: z.string().describe(`Last day of the leave. ${momentDescription}`),
  startWeekday: weekdaySchema.describe(startWeekdayDescription).optional(),
  endWeekday: weekdaySchema.describe(endWeekdayDescription).optional(),
  days: z.number().describe('Only for part of one day: 0.5 for a half day, 0.25 for a quarter, with startsAt and endsAt as the clock times it covers. Omit for whole days: the record counts the working days between them, leaving out the company\'s days off and holidays.').optional(),
  note: z.string().describe('The reason, in the requester\'s own words. Omit when they gave none.').optional(),
  originalLeaveHint: z.string().describe('Only when the person wants different days for a leave already approved and not yet started: that approved leave, by its exact leave ID or enough of the line leave_list shows for it to name exactly one. Never a new or intended date. Omit for a leave that replaces nothing.').optional(),
});

export const leaveRequestInputIntentSchema = leaveRequestInputSchema.partial();

export const leaveDecideInputSchema = z.strictObject({
  leaveHint: leaveHintSchema,
  decision: z.enum(WorkspaceDecision).describe('approved or rejected.'),
});

export const leaveDecideInputIntentSchema = z.strictObject({
  decision: z.enum(WorkspaceDecision).describe('approved or rejected.').optional(),
});

export const leaveUpdateInputSchema = z.strictObject({
  leaveHint: leaveHintSchema,
  kind: z.string().describe('The kind of leave, named as this company registers it. Omit to keep the kind it has.').optional(),
  startsAt: z.string().describe(`First day of the leave. ${momentDescription} Omit to keep the day it starts on.`).optional(),
  endsAt: z.string().describe(`Last day of the leave. ${momentDescription} Omit to keep the day it ends on.`).optional(),
  startWeekday: weekdaySchema.describe(startWeekdayDescription).optional(),
  endWeekday: weekdaySchema.describe(endWeekdayDescription).optional(),
  days: z.number().describe('Only for part of one day: 0.5 for a half day, 0.25 for a quarter. Omit for whole days: when the days change, the record counts the working days they cover.').optional(),
  note: z.string().describe('The reason, in the requester\'s own words. Omit to keep the note it has.').optional(),
  reason: z.string().describe('Why an administrator is correcting somebody else\'s leave, in their own words. It is not kept on the leave: the person whose leave it is reads it in the message that tells them of the change. Omit when correcting your own.').optional(),
});

export const leaveUpdateInputIntentSchema = leaveUpdateInputSchema.partial();

export const leaveDeleteInputSchema = z.strictObject({
  leaveHint: leaveHintSchema,
});

export const leaveDeleteInputIntentSchema = z.strictObject({});

export const leaveResultSchema = z.strictObject({
  leaveID: resourceIDSchema,
  personID: z.string(),
  person: z.string(),
  kindID: z.string(),
  kind: z.string(),
  days: z.number(),
  status: z.string(),
  isPaid: z.boolean(),
  isDeducted: z.boolean(),
  startDate: z.string(),
  endDate: z.string(),
  startsAt: z.string(),
  endsAt: z.string(),
  note: z.string().nullable(),
  originalLeaveID: resourceIDSchema.nullable().optional(),
  replacedLeave: z.strictObject({
    leaveID: resourceIDSchema,
    startDate: z.string(),
    endDate: z.string(),
  }).optional(),
});

export const leaveListResultSchema = z.strictObject({
  leave: z.array(leaveResultSchema),
  count: z.number().int().describe('How many rows this page holds.'),
  totalCount: listTotalCountSchema('rows'),
  nextCursor: listNextCursorSchema('rows').optional(),
  scope: z.string(),
  personID: z.string().nullable(),
  personName: z.string(),
  statusFilter: z.string().nullable(),
  registeredKinds: z.array(z.string()),
});

const leaveBalanceEntrySchema = z.strictObject({
  personID: z.string(),
  personName: z.string(),
  grantedDays: z.number().nullable(),
  remainingDays: z.number().nullable(),
  usedDays: z.number().nullable().describe('Approved leave of that year. Under unlimited tracking every kind of leave counts.'),
  reservedDays: z.number().nullable().describe('Leave of that year still waiting on a decision, which remainingDays does not take away yet.'),
  tracking: z.string(),
});

export const leaveBalanceResultSchema = z.strictObject({
  scope: z.string(),
  year: z.number().int(),
  count: z.number().int(),
  balances: z.array(leaveBalanceEntrySchema),
});

export const leaveGrantSetInputSchema = z.strictObject({
  personHint: z.string().describe(describePersonHint('The person whose entitlement to set')),
  days: z.number().describe('The leave they are entitled to in a year, in days. It replaces the number they had rather than adding to it, so a request for so many days more is read with leave_balance first and written as the total.'),
});

export const leaveGrantSetInputIntentSchema = leaveGrantSetInputSchema.partial();

export const leaveGrantSetResultSchema = leaveBalanceEntrySchema;

export const leaveReturnEarlyInputSchema = z.strictObject({
  location: z.string().describe('The registered work location they came back to, named as company_settings_get lists them. Omit when they did not say where.').optional(),
});

export const leaveReturnEarlyInputIntentSchema = leaveReturnEarlyInputSchema.partial();

export const leaveReturnEarlyResultSchema = z.strictObject({
  shortened: z.boolean(),
  leaveID: z.string().nullable(),
  endsAt: z.string().nullable(),
  days: z.number().nullable(),
});

export enum WorkspaceAttendanceKind {
  ClockIn = 'clock_in',
  ClockOut = 'clock_out',
}

const attendanceDayDescription = 'The day it happened, as yyyy-mm-dd in the company time zone.';
const attendanceTimeDescription = 'The time of day it happened, as 24-hour HH:MM:SS in the company time zone. HH:MM is the start of that minute.';

const attendanceHintSchema = z.string().min(1).max(256).describe(
  'Identifies the attendance record: its exact event ID, or the line attendance_list shows for that row, written as it appeared there (name · kind · yyyy-mm-dd HH:MM:SS). Resolved server-side; if it does not uniquely resolve, the call fails with a candidates list to retry against.',
);

const attendanceReasonSchema = z.string();

export const attendanceCurrentGetInputSchema = z.strictObject({});

export const attendanceListInputSchema = z.strictObject({
  personHints: z.array(z.string()).describe(personHintsDescription('attendance')).optional(),
  scope: z.enum(WorkspaceTaskScope).describe(whoseScopeDescription('attendance')).optional(),
  from: z.string().describe(`Earliest day to include. ${attendanceDayDescription} Omit to start thirty days ago.`).optional(),
  to: z.string().describe(`Latest day to include. ${attendanceDayDescription} Omit to end today.`).optional(),
  pageOffset: z.number().int().min(0).optional(),
  pageLimit: z.number().int().min(1).max(100).optional(),
  teamSearch: z.string().max(128).optional(),
  changedBySearch: z.string().max(128).optional(),
  selectedTeamKey: z.string().max(100).optional(),
  selectedChangedByID: z.string().uuid().optional(),
  handWrittenOnly: z.boolean().describe('Keep only the records somebody wrote or changed by hand, and drop the ones clocked live. A hand-written record carries the reason it was written, or the moment it was moved from, or both; a live clock carries neither. Use it for "what has been written by hand this month" or to review what an administrator entered for somebody. Omit for every record in the window.').optional(),
  limit: listLimitSchema('attendance records').optional(),
  cursor: listCursorSchema('attendance_list').optional(),
});

export const attendanceChangesPageGetInputSchema = z.strictObject({
  personHints: z.array(z.string()).describe(personHintsDescription('changed attendance')).optional(),
  scope: z.enum(WorkspaceTaskScope).describe(whoseScopeDescription('changed attendance')).optional(),
  from: z.string().describe(`Earliest day to include. ${attendanceDayDescription} Omit to start thirty days ago.`).optional(),
  to: z.string().describe(`Latest day to include. ${attendanceDayDescription} Omit to end today.`).optional(),
  selectedTeamKey: z.string().max(100).describe('Only people of this team, by the teamKey attendance_team_dashboard_get answers. unassigned is the people in no team.').optional(),
  teamSearch: z.string().max(128).describe('Only people of a team whose name holds this text.').optional(),
  selectedChangedByID: z.string().uuid().describe('Only what this person wrote or changed, by personID.').optional(),
  changedBySearch: z.string().max(128).describe('Only what was written or changed by somebody whose name or email holds this text.').optional(),
  limit: listLimitSchema('changes').optional(),
  cursor: listCursorSchema('attendance_changes_page_get').optional(),
  pageOffset: z.number().int().min(0).describe('How many changes to pass over, for a screen of numbered pages. Leave it out when paging with cursor.').optional(),
  pageLimit: z.number().int().min(1).max(100).describe('How many changes a numbered page holds, in place of limit.').optional(),
  handWrittenOnly: z.boolean().describe('Changes nothing: every record here was written or changed by hand.').optional(),
});

export const attendanceAddInputSchema = z.strictObject({
  personHint: z.string().describe(`${describePersonHint('The person the record belongs to')} Omit for the requester.`).optional(),
  kind: z.enum(WorkspaceAttendanceKind).describe('clock_in for arriving, clock_out for leaving.'),
  date: z.string().describe(`The day the person actually arrived or left. ${attendanceDayDescription} Omit it when only a time is known: the record takes the latest day that time has already come, today or else yesterday.`).optional(),
  time: z.string().describe(`The time they actually arrived or left. ${attendanceTimeDescription} Omit it, with date, for the moment this call is made; a date needs a time.`).optional(),
  location: z.string().describe('The work location the person names for this clock-in, such as the place in "clock me in at <place>". The record accepts only a work location the company has registered and refuses any other; attendance_current_get lists them. Left out, the clock-in is written at the company\'s first registered location, so leave it out only when the person named no place. clock_out does not use it.').optional(),
  reason: attendanceReasonSchema.describe('Why the record is being written by hand, in the requester\'s own words. It is kept when given and never demanded; somebody clocking in or out right now needs none.').optional(),
  reasonCode: z.enum(attendanceChangeReasons).describe('Structured change reason. New UI changes use this instead of a free-text note; legacy reason text remains supported.').optional(),
});

export const attendanceAddInputIntentSchema = attendanceAddInputSchema.partial();

export const attendanceCorrectionSchema = z.strictObject({
  eventHint: attendanceHintSchema,
  date: z.string().describe(`The day it actually happened. ${attendanceDayDescription} Omit to keep the day it has.`).optional(),
  time: z.string().describe(`The time it actually happened. ${attendanceTimeDescription} Omit to keep the time it has.`).optional(),
  location: z.string().describe('The registered work location it happened at. Omit to keep the one it has.').optional(),
});

export const attendanceUpdateInputSchema = z.strictObject({
  corrections: z.array(attendanceCorrectionSchema).describe('The records to correct, together. Correcting one record is an array of one. A day whose clock-in and clock-out both move goes in one call, because the record refuses a correction that would leave the day out of order partway through.'),
  reason: attendanceReasonSchema.describe('Why the records were wrong, in the requester\'s own words.').optional(),
  reasonCode: z.enum(attendanceChangeReasons).describe('Structured change reason. New UI changes use this instead of a free-text note; legacy reason text remains supported.').optional(),
  undoOnly: z.boolean().describe('Undo the last observed attendance change atomically. Unknown historical previous state is refused, never inferred as deletion.').optional(),
});

export const attendanceUpdateInputIntentSchema = z.strictObject({
  corrections: z.array(attendanceCorrectionSchema).describe('The records to correct, together.').optional(),
  reason: attendanceReasonSchema.describe('Why the records were wrong.').optional(),
  reasonCode: z.enum(attendanceChangeReasons).describe('Structured change reason. New UI changes use this instead of a free-text note; legacy reason text remains supported.').optional(),
  undoOnly: z.boolean().describe('Undo the last observed attendance change atomically. Unknown historical previous state is refused, never inferred as deletion.').optional(),
});

export const attendanceDeleteInputSchema = z.strictObject({
  eventHint: attendanceHintSchema,
  reason: attendanceReasonSchema.describe('Why the record should not be there, in the requester\'s own words.').optional(),
  reasonCode: z.enum(attendanceChangeReasons).describe('Structured change reason. New UI changes use this instead of a free-text note; legacy reason text remains supported.').optional(),
  undoOnly: z.boolean().describe('Undo the last observed attendance change atomically. Unknown historical previous state is refused, never inferred as deletion.').optional(),
});

export const attendanceDeleteInputIntentSchema = z.strictObject({
  reason: attendanceReasonSchema.describe('Why the record should not be there.').optional(),
  reasonCode: z.enum(attendanceChangeReasons).describe('Structured change reason. New UI changes use this instead of a free-text note; legacy reason text remains supported.').optional(),
  undoOnly: z.boolean().describe('Undo the last observed attendance change atomically. Unknown historical previous state is refused, never inferred as deletion.').optional(),
});

export const attendanceResultSchema = z.strictObject({
  eventID: resourceIDSchema,
  personID: z.string(),
  person: z.string(),
  kind: z.string(),
  date: z.string(),
  time: z.string(),
  occurredAt: z.string(),
  location: z.string().nullable(),
  wasCorrected: z.boolean(),
  originalDate: z.string().nullable(),
  originalTime: z.string().nullable(),
  originalOccurredAt: z.string().nullable(),
  originalLocation: z.string().nullable().optional(),
  previousRecorded: z.boolean().optional(),
  personEmail: z.string().nullable().optional(),
  changedByID: z.string().nullable().optional(),
  reason: z.string().nullable(),
  teamName: z.string().optional(),
  changedByName: z.string().nullable().optional(),
  changedByEmail: z.string().nullable().optional(),
  changedBySource: z.enum(['observed','legacy_subject']).optional(),
  changedAt: z.string().nullable().optional(),
});

export const attendanceListResultSchema = z.strictObject({
  scope: z.string(),
  personID: z.string().nullable(),
  personName: z.string(),
  from: z.string(),
  to: z.string(),
  serverTime: z.string(),
  backdatedAfterMinutes: z.number().int(),
  count: z.number().int(),
  attendance: z.array(attendanceResultSchema),
  totalCount: listTotalCountSchema('changes').optional(),
  nextCursor: listNextCursorSchema('changes').optional(),
  pageOffset: z.number().int().optional(),
  pageLimit: z.number().int().optional(),
});

export const legacyAttendanceResultSchema = z.object({
  eventID: resourceIDSchema,
  personID: z.string(),
  person: z.string(),
  kind: z.string(),
  date: z.string(),
  time: z.string(),
  occurredAt: z.string(),
  location: z.string().nullable(),
  wasCorrected: z.boolean(),
  originalDate: z.string().nullable(),
  originalTime: z.string().nullable(),
  originalOccurredAt: z.string().nullable(),
  reason: z.string().nullable(),
});

export const legacyAttendanceListResultSchema = z.object({
  scope: z.string(),
  personID: z.string().nullable(),
  personName: z.string(),
  from: z.string(),
  to: z.string(),
  serverTime: z.string(),
  backdatedAfterMinutes: z.number().int(),
  count: z.number().int(),
  attendance: z.array(legacyAttendanceResultSchema),
  totalCount: listTotalCountSchema('attendance records'),
  nextCursor: listNextCursorSchema('attendance records').optional(),
});

export const attendanceWriteResultSchema = z.strictObject({
  status: z.string(),
  eventID: z.string().nullable(),
  backdated: z.boolean(),
});

export const attendanceAddResultSchema = attendanceWriteResultSchema.extend({
  event: savedAttendanceEventSchema.optional(),
});

const calendarToolDefinitions: CapabilityToolDefinition[] = [
  {
    name: CalendarToolName.Add,
    namespace: 'calendar',
    answeredBy: CapabilityAnsweredBy.Record,
    privacyClass: 'workspace_calendar',
    policyResource: 'tool:event_add',
    description: 'Create a calendar event with a concrete time range. Resolve natural-language dates and times before calling. Use event_update for an existing event.',
    version: '2',
    estimatedLatency: CapabilityEstimatedLatency.Medium,
    inputSchema: calendarAddInputSchema,
    inputIntentSchema: calendarAddInputIntentSchema,
    result: {
      schema: calendarEventResultSchema,
      effects: [{
        objectType: 'calendar',
        effect: ResourceMutationEffect.Created,
        resultField: 'eventID',
        effectIdentity: ResourceEffectIdentity.ID,
      }],
    },
    sideEffect: CapabilitySideEffect.WorkspaceWrite,
    completionEvidence: { mode: 'success', action: 'write_calendar', targetKind: 'calendar' },
  },
  {
    name: CalendarToolName.List,
    namespace: 'calendar',
    answeredBy: CapabilityAnsweredBy.Record,
    privacyClass: 'workspace_calendar',
    policyResource: 'tool:event_list',
    description: "List calendar entries in a concrete time window. Reads the requester's own schedule unless personHints names other people or scope is all. Personal schedules include events they attend and company-open events. Each entry names its source; approved leave is read-only. Resolve natural-language dates to startsAt and endsAt before calling. A nextCursor in the result means more entries fall in the window than this page holds: read the next page before concluding that an entry is not there.",
    version: '4',
    estimatedLatency: CapabilityEstimatedLatency.Low,
    inputSchema: calendarListInputSchema,
    result: { schema: calendarListResultSchema, effects: [] },
    sideEffect: CapabilitySideEffect.Read,
  },
  {
    name: CalendarToolName.Update,
    namespace: 'calendar',
    answeredBy: CapabilityAnsweredBy.Record,
    privacyClass: 'workspace_calendar',
    policyResource: 'tool:event_update',
    description: 'Update explicit fields on a calendar event. Only the people in it, the member who asked for it, or an admin can change it, and anyone in the company can change an event open to the whole company; event_list marks the rest readOnly. eventHint is the exact event ID or exact event title from a event_list result, resolved server-side to the canonical event; use event_list first when neither is known. At least one mutable field is required.',
    version: '3',
    estimatedLatency: CapabilityEstimatedLatency.Medium,
    inputSchema: calendarUpdateInputSchema,
    inputIntentSchema: calendarUpdateInputIntentSchema,
    result: {
      schema: calendarEventResultSchema,
      effects: [{
        objectType: 'calendar',
        effect: ResourceMutationEffect.Updated,
        resultField: 'eventID',
        effectIdentity: ResourceEffectIdentity.ID,
      }],
    },
    sideEffect: CapabilitySideEffect.WorkspaceWrite,
    completionEvidence: { mode: 'success', action: 'write_calendar', targetKind: 'calendar' },
  },
  {
    name: CalendarToolName.Delete,
    namespace: 'calendar',
    answeredBy: CapabilityAnsweredBy.Record,
    privacyClass: 'workspace_calendar',
    policyResource: 'tool:event_delete',
    description: 'Permanently delete a calendar event. Only the people in it, the member who asked for it, or an admin can delete it, and anyone in the company can delete an event open to the whole company. eventHint is the exact event ID or exact event title from a event_list result, resolved server-side to the canonical event; use event_list first when neither is known. This action is irreversible.',
    version: '2',
    estimatedLatency: CapabilityEstimatedLatency.Medium,
    inputSchema: calendarDeleteInputSchema,
    inputIntentSchema: calendarDeleteInputIntentSchema,
    result: {
      schema: calendarDeleteResultSchema,
      effects: [{
        objectType: 'calendar',
        effect: ResourceMutationEffect.Deleted,
        resultField: 'eventID',
        effectIdentity: ResourceEffectIdentity.ID,
      }],
    },
    sideEffect: CapabilitySideEffect.Destructive,
    completionEvidence: { mode: 'success', action: 'write_calendar', targetKind: 'calendar' },
  },
];

const messageToolDefinitions: CapabilityToolDefinition[] = [
  {
    name: MessageToolName.Context,
    namespace: 'message',
    answeredBy: CapabilityAnsweredBy.Company,
    privacyClass: 'platform_message',
    policyResource: 'tool:message_context',
    description: 'Return the conversation the message arrived in, exactly as the messenger holds it, with its thread, requester, and bot identities.',
    version: '2',
    estimatedLatency: CapabilityEstimatedLatency.Low,
    inputSchema: messageContextInputSchema,
    result: { schema: messageContextResultSchema, effects: [] },
    sideEffect: CapabilitySideEffect.Read,
  },
  {
    name: MessageToolName.Search,
    namespace: 'message',
    answeredBy: CapabilityAnsweredBy.Company,
    privacyClass: 'platform_message',
    policyResource: 'tool:message_search',
    description: 'Find messages in an exact conversation scope, read a conversation or one of its threads, or read known messages in full. Searching by queries returns message IDs with a short preview around the match. Without queries the messages come complete, newest first, and so do the ones messageIDs names, which is what you need before rewriting or summarising a long message rather than a phrase inside it. Each says who wrote it and carries its files, reactions, mentions and the question the agent asked with it. Through the agent this reads only conversations both the requester and the agent can open; the requester\'s own API call reads everything the requester can. A search reads the conversation newest first, a window at a time; a nextCursor means older messages remain, so read on before concluding a message is not there.',
    version: '2',
    estimatedLatency: CapabilityEstimatedLatency.Low,
    inputSchema: messageSearchInputSchema,
    result: { schema: messageSearchResultSchema, effects: [] },
    sideEffect: CapabilitySideEffect.Read,
  },
  {
    name: MessageToolName.Send,
    namespace: 'message',
    answeredBy: CapabilityAnsweredBy.Company,
    privacyClass: 'platform_message',
    policyResource: 'tool:message_send',
    description: 'Send a message to a direct message, channel, or the current conversation. attachments uploads workspace files with the message. For targetType=channel, name the channel with channelName; only pass a channelID a tool result gave you. Never answer the person you are replying to with this tool — the final reply is delivered for you. To correct a sent message, use message_update.',
    version: '4',
    estimatedLatency: CapabilityEstimatedLatency.Medium,
    inputSchema: messageSendInputSchema,
    inputIntentSchema: messageSendInputIntentSchema,
    result: {
      schema: messageSendResultSchema,
      effects: [{
        objectType: 'message',
        effect: ResourceMutationEffect.Sent,
        resultField: 'messageIDs',
        effectIdentity: ResourceEffectIdentity.ID,
      }],
    },
    sideEffect: CapabilitySideEffect.ExternalSend,
    idempotency: { supported: true, required: false, scope: 'operation' },
    approvalQuotedField: 'message',
    completionEvidence: { mode: 'success', action: 'send_message', targetKind: 'message' },
  },
  {
    name: MessageToolName.Update,
    namespace: 'message',
    answeredBy: CapabilityAnsweredBy.Company,
    privacyClass: 'platform_message',
    policyResource: 'tool:message_update',
    description: 'Change a message the assistant or the requester wrote. To correct it, pass oldText, one exact span copied verbatim from a message_search preview or from the message you sent, and newText; the rest stays untouched, and oldText must appear exactly once or the call fails without changing anything and returns the message as it currently reads, so retry with a span copied from that. To rewrite it, pass text, which replaces the whole message; read it in full first with message_search messageIDs. This is the tool for every correction to something you already posted: when the user points out a mistake, fix that message instead of posting a correction as a new one. It runs immediately without asking the user to confirm. attachments uploads workspace files into the edited message; pass it alone to add a file, such as an inbound image original, without changing the text.',
    version: '4',
    estimatedLatency: CapabilityEstimatedLatency.Medium,
    inputSchema: messageUpdateInputSchema,
    inputIntentSchema: messageUpdateInputIntentSchema,
    result: {
      schema: messageUpdateResultSchema,
      effects: [{
        objectType: 'message',
        effect: ResourceMutationEffect.Updated,
        resultField: 'messageID',
        effectIdentity: ResourceEffectIdentity.ID,
      }],
    },
    sideEffect: CapabilitySideEffect.ExternalWrite,
    completionEvidence: { mode: 'success', action: 'update_message', targetKind: 'message' },
  },
  {
    name: MessageToolName.Delete,
    namespace: 'message',
    answeredBy: CapabilityAnsweredBy.Company,
    privacyClass: 'platform_message',
    policyResource: 'tool:message_delete',
    description: 'Permanently delete exact message IDs from message_search. You may delete yours, the assistant\'s, or anyone\'s if you hold the channel admin role. List only the exact messages the user asked to remove; when several search matches quote or mention the same text, pick the one message that is the target itself, never the whole match list. Deleting a message that starts a thread also deletes every reply under it. A call that does not list those replies deletes nothing and names them, so the user can say whether they go too.',
    version: '2',
    estimatedLatency: CapabilityEstimatedLatency.Medium,
    inputSchema: messageDeleteInputSchema,
    inputIntentSchema: messageDeleteInputIntentSchema,
    result: {
      schema: messageDeleteResultSchema,
      effects: [{
        objectType: 'message',
        effect: ResourceMutationEffect.Deleted,
        resultField: 'messageIDs',
        effectIdentity: ResourceEffectIdentity.ID,
      }],
    },
    sideEffect: CapabilitySideEffect.Destructive,
    completionEvidence: { mode: 'success', action: 'delete_message', targetKind: 'message' },
  },
  {
    name: MessageToolName.QuestionAnswer,
    namespace: 'message',
    answeredBy: CapabilityAnsweredBy.Company,
    privacyClass: 'platform_message',
    policyResource: 'tool:message_question_answer',
    description: "Answer a question the agent put to the requester by choosing one of its options, as pressing the button in the messenger does: an approval it waits for, or a choice. Only the requester's own unanswered questions are answered, and only with what the requester decided. An option the question does not offer sends nothing and lists the options and their fields. A question that waits to run a call needs the permission that call needs, so approving a deletion takes a connection that may delete. To answer in words instead, use message_send with replyToMessageID.",
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Medium,
    modelVisibility: CapabilityModelVisibility.Hidden,
    inputSchema: messageQuestionAnswerInputSchema,
    inputIntentSchema: messageQuestionAnswerInputSchema.partial(),
    result: {
      schema: messageQuestionAnswerResultSchema,
      effects: [{
        objectType: 'message',
        effect: ResourceMutationEffect.Sent,
        resultField: 'messageID',
        effectIdentity: ResourceEffectIdentity.ID,
      }],
    },
    sideEffect: CapabilitySideEffect.ExternalSend,
    idempotency: { supported: true, required: false, scope: 'operation' },
  },
  {
    name: MessageToolName.AttachmentDownload,
    namespace: 'message',
    answeredBy: CapabilityAnsweredBy.Company,
    privacyClass: 'platform_message',
    policyResource: 'tool:message_attachment_download',
    description: `Download the files attached to a message the requester can read: the answer gives each file an address that opens it for ${downloadAddressLifetime}. ${callAgainUntilReady}`,
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.High,
    modelVisibility: CapabilityModelVisibility.Hidden,
    inputSchema: messageAttachmentDownloadInputSchema,
    inputIntentSchema: messageAttachmentDownloadInputSchema.partial(),
    result: { schema: messageAttachmentDownloadResultSchema, effects: [] },
    sideEffect: CapabilitySideEffect.Read,
  },
  {
    name: MessageToolName.ReactionAdd,
    namespace: 'message',
    answeredBy: CapabilityAnsweredBy.Company,
    privacyClass: 'platform_message',
    policyResource: 'tool:message_reaction_add',
    description: 'Add an emoji reaction to a message as the requester, the way their messenger screen does.',
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Medium,
    inputSchema: messageReactionInputSchema,
    inputIntentSchema: messageReactionInputSchema.partial(),
    result: { schema: messageReactionResultSchema, effects: [{ objectType: 'message', effect: ResourceMutationEffect.Updated, resultField: 'messageID', effectIdentity: ResourceEffectIdentity.ID }] },
    sideEffect: CapabilitySideEffect.ExternalWrite,
  },
  {
    name: MessageToolName.ReactionDelete,
    namespace: 'message',
    answeredBy: CapabilityAnsweredBy.Company,
    privacyClass: 'platform_message',
    policyResource: 'tool:message_reaction_delete',
    description: 'Take back a reaction the requester left on a message. Name the emoji the same way it was added; a reaction the requester never left changes nothing.',
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Medium,
    inputSchema: messageReactionInputSchema,
    inputIntentSchema: messageReactionInputSchema.partial(),
    result: { schema: messageReactionResultSchema, effects: [{ objectType: 'message', effect: ResourceMutationEffect.Updated, resultField: 'messageID', effectIdentity: ResourceEffectIdentity.ID }] },
    sideEffect: CapabilitySideEffect.ExternalWrite,
  },
  {
    name: MessageToolName.ConversationHide,
    namespace: 'message',
    answeredBy: CapabilityAnsweredBy.Company,
    privacyClass: 'platform_message',
    policyResource: 'tool:conversation_hide',
    description: 'Hide the requester\'s direct conversation with one person from their own conversation list. Nothing is deleted and nobody else is affected; conversation_reveal shows it again.',
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Medium,
    inputSchema: conversationVisibilityInputSchema,
    inputIntentSchema: conversationVisibilityInputSchema.partial(),
    result: { schema: conversationVisibilityResultSchema, effects: [{ objectType: 'conversation', effect: ResourceMutationEffect.Updated, resultField: 'conversationID', effectIdentity: ResourceEffectIdentity.ID }] },
    sideEffect: CapabilitySideEffect.ExternalWrite,
  },
  {
    name: MessageToolName.ConversationReveal,
    namespace: 'message',
    answeredBy: CapabilityAnsweredBy.Company,
    privacyClass: 'platform_message',
    policyResource: 'tool:conversation_reveal',
    description: 'Show a direct conversation the requester hid with conversation_hide in their conversation list again.',
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Medium,
    inputSchema: conversationVisibilityInputSchema,
    inputIntentSchema: conversationVisibilityInputSchema.partial(),
    result: { schema: conversationVisibilityResultSchema, effects: [{ objectType: 'conversation', effect: ResourceMutationEffect.Updated, resultField: 'conversationID', effectIdentity: ResourceEffectIdentity.ID }] },
    sideEffect: CapabilitySideEffect.ExternalWrite,
  },
];

const imageGenerateInputSchema = z.strictObject({
  aspectRatio: z.enum(["1:1", "16:9", "9:16", "4:3", "3:4", "3:2", "2:3"]).describe("Output aspect ratio. Defaults to 1:1 if omitted.").optional(),
  path: z.string().describe("Absolute workspace path to save the generated PNG, e.g. /workspace/shared/logo.png. Must be under /workspace and end in .png."),
  prompt: z.string().describe("Detailed description of the image to generate. Write it like describing a scene to an artist, not a keyword list."),
});

const imageGenerateInputIntentSchema = imageGenerateInputSchema.partial();

const imageGenerateResultSchema = z.strictObject({
  status: z.literal('ok'),
  path: resourceIDSchema.describe('Workspace path the generated PNG was saved to.'),
  attachments: z.array(imageReadAttachmentSchema).min(1),
});

const fileToolDefinitions: CapabilityToolDefinition[] = [
  {
    name: DocumentToolName.Read,
    namespace: 'document',
    answeredBy: CapabilityAnsweredBy.Company,
    privacyClass: 'workspace_document',
    policyResource: 'tool:document_read',
    description: 'Read a workspace document and return Markdown content. path takes an exact /workspace path, or an attachment\'s exact url copied verbatim from the conversation — a document attached to an earlier message is fetched by that url. Never invent a filesystem path from a url. Use image_read for image files.',
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.High,
    modelVisibility: CapabilityModelVisibility.Hidden,
    inputSchema: documentReadInputSchema,
    result: { schema: documentReadResultSchema, effects: [] },
    sideEffect: CapabilitySideEffect.Read,
  },
  {
    name: ImageToolName.Read,
    namespace: 'image',
    answeredBy: CapabilityAnsweredBy.Company,
    privacyClass: 'workspace_document',
    policyResource: 'tool:image_read',
    description: 'Read a workspace image and return a base64 attachment. path takes an exact /workspace path, or an attachment\'s exact url copied verbatim from the conversation — an image attached to an earlier message is fetched by that url. Never invent a filesystem path from a url. Use document_read for document files.',
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Medium,
    modelVisibility: CapabilityModelVisibility.Hidden,
    inputSchema: imageReadInputSchema,
    result: { schema: imageReadResultSchema, effects: [] },
    sideEffect: CapabilitySideEffect.Read,
    isBroughtByEveryHarness: true,
  },
  {
    name: "image_generate",
    namespace: "image",
    answeredBy: CapabilityAnsweredBy.Company,
    privacyClass: "workspace_document",
    policyResource: "tool:image_generate",
    description: "Generate a new image from a text prompt and save it to a workspace path. Provide an absolute /workspace output path ending in .png. Optionally set aspectRatio. Returns the saved image as an attachment. Use image_read instead if you need to read an existing image file.",
    version: "1",
    estimatedLatency: CapabilityEstimatedLatency.High,
    inputSchema: imageGenerateInputSchema,
    inputIntentSchema: imageGenerateInputIntentSchema,
    result: { schema: imageGenerateResultSchema, effects: [{ objectType: "image", effect: ResourceMutationEffect.Created, resultField: "path", effectIdentity: ResourceEffectIdentity.Path }] },
    sideEffect: CapabilitySideEffect.ExternalWrite,
  },
];

const artifactToolDefinitions: CapabilityToolDefinition[] = [
  {
    name: ArtifactToolName.Review,
    namespace: 'artifact',
    answeredBy: CapabilityAnsweredBy.Company,
    privacyClass: 'workspace_document',
    policyResource: 'tool:artifact_review',
    description: 'Review rendered artifact screenshots against a concrete intent and rubric, returning typed visual issues and suggested fixes.',
    version: '2',
    estimatedLatency: CapabilityEstimatedLatency.High,
    inputSchema: artifactReviewInputSchema,
    result: {
      schema: artifactReviewResultSchema,
      effects: [],
      evidenceCondition: { resultField: 'passed', equals: true },
    },
    sideEffect: CapabilitySideEffect.Read,
  },
];

const webFetchInputSchema = z.strictObject({
  allowedDomains: z.array(z.string()).describe("If set, only URLs from these domains are fetched; others are skipped with an error. Useful for safety when the URL list is dynamic.").optional(),
  blockedDomains: z.array(z.string()).describe("Domains to refuse fetching even if present in urls, e.g. [\"malicious.example\"]. Supplements the built-in block list.").optional(),
  maxContentTokens: z.int().describe("Soft cap on tokens returned per URL. Defaults to 50000; maximum is 100000. Reduce when fetching many URLs.").optional(),
  urls: z.array(z.string()).describe("List of fully-qualified public URLs to fetch, e.g. [\"https://example.com/article\"]. Maximum 10 URLs per call. Localhost and private IPs are blocked."),
});

export const webFetchResultSchema = z.strictObject({
  provider: z.string(),
  remoteLLMInvolved: z.boolean(),
  compatibility: z.string(),
  results: z.array(z.strictObject({
    url: z.string().describe('URL that was asked for. Empty when the provider answered several URLs as one combined text.'),
    finalURL: z.string(),
    title: z.string(),
    content: z.string(),
  })),
  errors: z.array(z.strictObject({
    url: z.string(),
    error: z.string(),
  })),
});

const webToolDefinitions: CapabilityToolDefinition[] = [
  {
    name: WebToolName.Search,
    namespace: 'web',
    answeredBy: CapabilityAnsweredBy.Company,
    privacyClass: 'public_web',
    policyResource: 'tool:web_search',
    description: 'Search the public web and return ranked result snippets. Use this when you need current information, facts, or links that are not already in context. Do not use for workspace data, calendar, mail, or tasks — those have dedicated tools.',
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Medium,
    inputSchema: webSearchInputSchema,
    result: { schema: webSearchResultSchema, effects: [] },
    sideEffect: CapabilitySideEffect.Read,
  },
  {
    name: WebToolName.Fetch,
    namespace: "web",
    answeredBy: CapabilityAnsweredBy.Company,
    privacyClass: "public_web",
    policyResource: "tool:web_fetch",
    description: "Fetch and return the text content of one or more public URLs. Use after web_search when you need the full page content, not just a snippet. Do not fetch localhost or private network addresses — those are blocked.",
    version: "1",
    estimatedLatency: CapabilityEstimatedLatency.Medium,
    inputSchema: webFetchInputSchema,
    result: { schema: webFetchResultSchema, effects: [] },
    sideEffect: CapabilitySideEffect.Read,
  },
];

const leaveToolDefinitions: CapabilityToolDefinition[] = [
  {
    name: 'leave_list',
    namespace: 'leave',
    answeredBy: CapabilityAnsweredBy.Record,
    privacyClass: 'workspace_leave',
    policyResource: 'tool:leave_list',
    description: "List leave in the record. Use this to answer 'when am I off', 'who is away next week', or 'what have I not had decided yet'. It reads the requester's own leave unless personHints names other people or scope is all. registeredKinds in the result names the leave types this company offers, which is what leave_request takes. A nextCursor in the result means more leave matches than this page holds: read the next page before concluding that somebody is not away.",
    version: '2',
    estimatedLatency: CapabilityEstimatedLatency.Low,
    inputSchema: leaveListInputSchema,
    result: { schema: leaveListResultSchema, effects: [] },
    sideEffect: CapabilitySideEffect.Read,
  },
  {
    name: 'leave_balance',
    namespace: 'leave',
    answeredBy: CapabilityAnsweredBy.Record,
    privacyClass: 'workspace_leave',
    policyResource: 'tool:leave_balance',
    description: "Read how much leave is left for a year. Use this to answer 'how many days do I have left'. The default scope is the requester; scope all is everybody who works here, which is what reviewing entitlements wants. usedDays is approved leave and reservedDays is leave still waiting on a decision. tracking is unlimited when the company grants no fixed entitlement, and then grantedDays and remainingDays are null rather than zero. Somebody whose balance the requester may not read comes back with null day counts rather than failing.",
    version: '3',
    estimatedLatency: CapabilityEstimatedLatency.Low,
    inputSchema: leaveBalanceInputSchema,
    result: { schema: leaveBalanceResultSchema, effects: [] },
    sideEffect: CapabilitySideEffect.Read,
  },
  {
    name: 'leave_request',
    namespace: 'leave',
    answeredBy: CapabilityAnsweredBy.Record,
    privacyClass: 'workspace_leave',
    policyResource: 'tool:leave_request',
    description: 'File a leave request. It is filed as requested and grants nothing until somebody decides it. Whether the leave is paid and whether it consumes the entitlement follow from the kind, so do not ask the requester for either. It is the requester\'s own leave unless personHint names somebody else, which only an administrator may do. To move an approved leave that has not started to other days, file the new days with originalLeaveHint naming it: the approved leave stands until the new one is approved and is removed when it is.',
    version: '4',
    estimatedLatency: CapabilityEstimatedLatency.Medium,
    inputSchema: leaveRequestInputSchema,
    inputIntentSchema: leaveRequestInputIntentSchema,
    result: {
      schema: leaveResultSchema,
      effects: [{
        objectType: 'leave',
        effect: ResourceMutationEffect.Created,
        resultField: 'leaveID',
        effectIdentity: ResourceEffectIdentity.ID,
      }],
    },
    sideEffect: CapabilitySideEffect.WorkspaceWrite,
    completionEvidence: { mode: 'success', action: 'write_leave', targetKind: 'leave' },
  },
  {
    name: 'leave_update',
    namespace: 'leave',
    answeredBy: CapabilityAnsweredBy.Record,
    privacyClass: 'workspace_leave',
    policyResource: 'tool:leave_update',
    description: 'Correct a leave that was filed wrong: its days, its kind, how much entitlement it consumes, or the note. A person corrects their own while it is still waiting on a decision; an administrator corrects anybody\'s at any time, which is how a leave filed for the wrong year is moved to the right one. Only the fields you pass change. When an administrator moves somebody else\'s leave to other days, that person is told by direct message, with the reason if one is passed.',
    version: '4',
    estimatedLatency: CapabilityEstimatedLatency.Medium,
    inputSchema: leaveUpdateInputSchema,
    inputIntentSchema: leaveUpdateInputIntentSchema,
    result: {
      schema: leaveResultSchema,
      effects: [{
        objectType: 'leave',
        effect: ResourceMutationEffect.Updated,
        resultField: 'leaveID',
        effectIdentity: ResourceEffectIdentity.ID,
      }],
    },
    sideEffect: CapabilitySideEffect.WorkspaceWrite,
    completionEvidence: { mode: 'success', action: 'write_leave', targetKind: 'leave' },
  },
  {
    name: 'leave_delete',
    namespace: 'leave',
    answeredBy: CapabilityAnsweredBy.Record,
    privacyClass: 'workspace_leave',
    policyResource: 'tool:leave_delete',
    description: 'Take a leave back out of the record entirely, as though it was never filed. A person takes back their own while it is still waiting on a decision or approved and not yet started; an administrator takes back anybody\'s. Entitlement an approved leave spent comes back with it. To refuse a leave rather than erase it, decide it rejected.',
    version: '3',
    estimatedLatency: CapabilityEstimatedLatency.Medium,
    inputSchema: leaveDeleteInputSchema,
    inputIntentSchema: leaveDeleteInputIntentSchema,
    result: {
      schema: leaveResultSchema,
      effects: [{
        objectType: 'leave',
        effect: ResourceMutationEffect.Deleted,
        resultField: 'leaveID',
        effectIdentity: ResourceEffectIdentity.ID,
      }],
    },
    sideEffect: CapabilitySideEffect.Destructive,
    completionEvidence: { mode: 'success', action: 'write_leave', targetKind: 'leave' },
  },
  {
    name: 'leave_decide',
    namespace: 'leave',
    answeredBy: CapabilityAnsweredBy.Record,
    privacyClass: 'workspace_leave',
    policyResource: 'tool:leave_decide',
    description: 'Approve or reject a leave request. Only an administrator may, and the record refuses anybody else. An approval is what spends the entitlement.',
    version: '2',
    estimatedLatency: CapabilityEstimatedLatency.Medium,
    inputSchema: leaveDecideInputSchema,
    inputIntentSchema: leaveDecideInputIntentSchema,
    result: {
      schema: leaveResultSchema,
      effects: [{
        objectType: 'leave',
        effect: ResourceMutationEffect.Updated,
        resultField: 'leaveID',
        effectIdentity: ResourceEffectIdentity.ID,
      }],
    },
    sideEffect: CapabilitySideEffect.WorkspaceWrite,
    completionEvidence: { mode: 'success', action: 'write_leave', targetKind: 'leave' },
  },
  {
    name: 'leave_grant_set',
    namespace: 'leave',
    answeredBy: CapabilityAnsweredBy.Record,
    privacyClass: 'workspace_leave',
    policyResource: 'tool:leave_grant_set',
    description: "Set how much leave one person is entitled to in a year. Only an administrator may, and the record refuses anybody else. The number replaces every grant they hold, so 'give them three more days' is read with leave_balance first and written as the total. Somebody who has never been given a number of their own holds the company's annual grant, which company_settings_get answers as leaveDays.",
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Medium,
    inputSchema: leaveGrantSetInputSchema,
    inputIntentSchema: leaveGrantSetInputIntentSchema,
    result: { schema: leaveGrantSetResultSchema, effects: [{ objectType: 'leave_grant', effect: ResourceMutationEffect.Updated, resultField: 'personID', effectIdentity: ResourceEffectIdentity.ID }] },
    sideEffect: CapabilitySideEffect.WorkspaceWrite,
  },
  {
    name: 'leave_return_early',
    namespace: 'leave',
    answeredBy: CapabilityAnsweredBy.Record,
    privacyClass: 'workspace_leave',
    policyResource: 'tool:leave_return_early',
    description: 'Return to work early, before the leave was due to end. The leave the requester is on stops at this moment, the entitlement it no longer spends comes back to them, and they are clocked in. Use it when somebody who is away says they are back; clocking in on an ordinary day is attendance_add. It is the requester\'s own leave and nobody else\'s. shortened is false when no leave was covering the moment, and they are clocked in either way.',
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Medium,
    inputSchema: leaveReturnEarlyInputSchema,
    inputIntentSchema: leaveReturnEarlyInputIntentSchema,
    result: { schema: leaveReturnEarlyResultSchema, effects: [{ objectType: 'leave', effect: ResourceMutationEffect.Updated, resultField: 'leaveID', effectIdentity: ResourceEffectIdentity.ID, when: { resultField: 'shortened', equals: true } }] },
    sideEffect: CapabilitySideEffect.WorkspaceWrite,
    completionEvidence: { mode: 'success', action: 'write_leave', targetKind: 'leave' },
  },
];

const attendanceToolDefinitions: CapabilityToolDefinition[] = [
  {
    name: 'attendance_team_page_get',
    namespace: 'attendance',
    answeredBy: CapabilityAnsweredBy.Record,
    privacyClass: 'workspace_attendance',
    policyResource: 'tool:attendance_team_page_get',
    description: 'Read one authorized page of team attendance counts or employees for the current company day. Team cards contain current-state counts, up to four named colleagues per state and the work locations of those working; the team of the caller comes first. Without a team the employee page reads the whole company. Employee search, location and status filtering happen before paging. Historical records are read separately.',
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Low,
    modelVisibility: CapabilityModelVisibility.Hidden,
    inputSchema: attendanceTeamPageInputSchema,
    result: { schema: attendanceTeamPageSchema.omit({companyName:true,companySummary:true}), effects: [] },
    sideEffect: CapabilitySideEffect.Read,
  },
  {
    name: 'attendance_team_dashboard_get',
    namespace: 'attendance',
    answeredBy: CapabilityAnsweredBy.Record,
    privacyClass: 'workspace_attendance',
    policyResource: 'tool:attendance_team_dashboard_get',
    description: 'Read one authorized page of team attendance counts or employees for the current company day. Team cards contain current-state counts, up to four named colleagues per state and the work locations of those working; the team of the caller comes first. Without a team the employee page reads the whole company. Employee search, location and status filtering happen before paging. Historical records are read separately.',
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Low,
    modelVisibility: CapabilityModelVisibility.Hidden,
    inputSchema: attendanceTeamPageInputSchema,
    result: { schema: attendanceTeamPageSchema, effects: [] },
    sideEffect: CapabilitySideEffect.Read,
  },
  {
    name: 'attendance_current_get',
    namespace: 'attendance',
    answeredBy: CapabilityAnsweredBy.Record,
    privacyClass: 'workspace_attendance',
    policyResource: 'tool:attendance_current_get',
    description: 'Read the authenticated requester\'s actionable attendance state in one record snapshot: company time zone and clock, registered work locations, today\'s events, the latest event across all dates, and currently active approved leave. Accepts no member or company selection. This snapshot contains no colleague rows or period totals; use attendance_list for history.',
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Low,
    modelVisibility: CapabilityModelVisibility.Hidden,
    inputSchema: attendanceCurrentGetInputSchema,
    result: { schema: currentAttendanceSchema, effects: [] },
    sideEffect: CapabilitySideEffect.Read,
  },
  {
    name: 'attendance_list',
    namespace: 'attendance',
    answeredBy: CapabilityAnsweredBy.Record,
    privacyClass: 'workspace_attendance',
    policyResource: 'tool:attendance_list',
    description: "List clock-ins and clock-outs as the record holds them. Use this to answer 'when did I come in', 'was anybody late this week', or to find the record another attendance tool is about to correct. Dates are yyyy-mm-dd and times are 24-hour HH:MM:SS, both in the company time zone. Without from and to it covers the last thirty days. Each page is the newest records not yet shown, listed oldest first, and nextCursor reaches the older ones: while it is present, the records shown are not all the window holds. It reads the requester's own attendance unless personHints names other people or scope is all. Each row says whether it was written by hand: reason is what the writer gave, and originalDate with originalTime are the moment it was moved from, both null when it was never moved. handWrittenOnly keeps those rows alone. serverTime is the record's own clock, which is the one to compare a moment against rather than the caller's; backdatedAfterMinutes is how far into the past a moment has to be before writing it counts as writing after the fact.",
    version: '4',
    estimatedLatency: CapabilityEstimatedLatency.Low,
    inputSchema: attendanceListInputSchema,
    result: { schema: legacyAttendanceListResultSchema, effects: [] },
    sideEffect: CapabilitySideEffect.Read,
  },
  {
    name: 'attendance_changes_page_get',
    namespace: 'attendance',
    answeredBy: CapabilityAnsweredBy.Record,
    privacyClass: 'workspace_attendance',
    policyResource: 'tool:attendance_changes_page_get',
    description: "Get a page of the attendance changes made by hand, newest change first: who wrote or moved each clock-in and clock-out, when, why, and the date, time and place it held before. attendance_list answers the same records without who changed them. changedBySource is legacy_subject for a change from before the record kept its author, and then changedByID is the person the record belongs to. Only a company administrator may read it.",
    version: '2',
    modelVisibility: CapabilityModelVisibility.Hidden,
    estimatedLatency: CapabilityEstimatedLatency.Low,
    inputSchema: attendanceChangesPageGetInputSchema,
    result: { schema: attendanceListResultSchema, effects: [] },
    sideEffect: CapabilitySideEffect.Read,
  },
  {
    name: 'attendance_add',
    namespace: 'attendance',
    answeredBy: CapabilityAnsweredBy.Record,
    privacyClass: 'workspace_attendance',
    policyResource: 'tool:attendance_add',
    description: "Write one attendance record, a clock-in or clock-out, at the moment it actually happened. Omit date and time for right now, which is what somebody clocking in as they arrive means. A person writes their own record from the last three days and it goes in at once, with status added and its eventID. A press right now that reverses the one before it within a minute, clocking back in at the same place or clocking straight out again, takes that earlier record back instead of adding one: status removed, eventID names the record taken back, and that is a finished answer too. A clock-in right now while a shift is still open clocks that shift out at the same moment before the new one starts, so moving to another place ends one shift where the next begins. Reaching further back is an administrator's to write, for anybody. Asked by anybody else it comes back with status asked and no eventID, and the administrators have already been told what was asked for: that is a finished answer and the task is done. Say an administrator was asked and leave it there; do not call this again. A moment in the future is refused. A place the person names goes in location in this same call, never into a correction afterwards. reason says why a record is being written by hand, and is kept when given, never demanded.",
    version: '4',
    estimatedLatency: CapabilityEstimatedLatency.Medium,
    inputSchema: attendanceAddInputSchema,
    inputIntentSchema: attendanceAddInputIntentSchema,
    result: { schema: attendanceAddResultSchema, effects: [{ objectType: 'attendance', effect: ResourceMutationEffect.Created, resultField: 'eventID', effectIdentity: ResourceEffectIdentity.ID, when: { resultField: 'status', equals: 'added' }  }, { objectType: 'attendance', effect: ResourceMutationEffect.Deleted, resultField: 'eventID', effectIdentity: ResourceEffectIdentity.ID, when: { resultField: 'status', equals: 'removed' } }] },
    sideEffect: CapabilitySideEffect.WorkspaceWrite,
  },
  {
    name: 'attendance_update',
    namespace: 'attendance',
    answeredBy: CapabilityAnsweredBy.Record,
    privacyClass: 'workspace_attendance',
    policyResource: 'tool:attendance_update',
    description: 'Correct the day, the time, or the work location of attendance records that were written wrong, all in one call. What the record held before the correction is kept alongside it, with the reason. A person corrects their own records from the last three days. Correcting an older one, or anybody else\'s, is an administrator\'s: asked by anybody else it comes back with status asked, the administrators have been told, and the task is done. Say an administrator was asked; do not call this again.',
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Medium,
    inputSchema: attendanceUpdateInputSchema,
    inputIntentSchema: attendanceUpdateInputIntentSchema,
    result: { schema: attendanceWriteResultSchema, effects: [{ objectType: 'attendance', effect: ResourceMutationEffect.Updated, resultField: 'eventID', effectIdentity: ResourceEffectIdentity.ID, when: { resultField: 'status', equals: 'corrected' } }] },
    sideEffect: CapabilitySideEffect.WorkspaceWrite,
  },
  {
    name: 'attendance_delete',
    namespace: 'attendance',
    answeredBy: CapabilityAnsweredBy.Record,
    privacyClass: 'workspace_attendance',
    policyResource: 'tool:attendance_delete',
    description: 'Remove an attendance record that should never have been there. The record stops counting, and who removed it and why stays in the record. A person removes their own records from the last three days. Removing an older one, or anybody else\'s, is an administrator\'s: asked by anybody else it comes back with status asked, the administrators have been told, and the task is done. Say an administrator was asked; do not call this again.',
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Medium,
    inputSchema: attendanceDeleteInputSchema,
    inputIntentSchema: attendanceDeleteInputIntentSchema,
    result: { schema: attendanceWriteResultSchema, effects: [{ objectType: 'attendance', effect: ResourceMutationEffect.Deleted, resultField: 'eventID', effectIdentity: ResourceEffectIdentity.ID, when: { resultField: 'status', equals: 'removed' } }] },
    sideEffect: CapabilitySideEffect.WorkspaceWrite,
  },
];

const capabilityToolDefinitions: CapabilityToolDefinition[] = [
  ...scheduleToolDefinitions,
  ...memoryToolDefinitions,
  ...taskToolDefinitions,
  ...taskReportToolDefinitions,
  ...leaveWorkingDaysToolDefinitions,
  ...attendanceWorkStatusToolDefinitions,
  ...currencyToolDefinitions,
  ...dataRoomShownToolDefinitions,
  ...peopleToolDefinitions,
  ...calendarToolDefinitions,
  ...calendarSubscriptionToolDefinitions,
  ...leaveToolDefinitions,
  ...attendanceToolDefinitions,
  ...messageToolDefinitions,
  ...conversationToolDefinitions,
  ...messageReadingToolDefinitions,
  ...channelToolDefinitions,
  ...channelOrderToolDefinitions,
  ...consentToolDefinitions,
  ...personAccountToolDefinitions,
  ...personAccessToolDefinitions,
  ...webToolDefinitions,
  ...fileToolDefinitions,
  ...browserToolDefinitions,
  ...desktopToolDefinitions,
  ...artifactToolDefinitions,
  ...companyToolDefinitions,
  ...dataRoomToolDefinitions,
  ...taskInvitationToolDefinitions,
  ...circleToolDefinitions,
  ...crmToolDefinitions,
  ...settingsToolDefinitions,
  ...modelRuleToolDefinitions,
  ...secretToolDefinitions,
  ...pluginToolDefinitions,
  ...reportAndBlockToolDefinitions,
  ...connectionToolDefinitions,
  ...creditsToolDefinitions,
  ...billingToolDefinitions,
  ...fileStorageToolDefinitions,
  ...fileUploadToolDefinitions,
  ...workspaceFileToolDefinitions,
  ...personPictureToolDefinitions,
  ...notificationToolDefinitions,
  ...speechToolDefinitions,
  ...mailToolDefinitions,
  ...hostToolDefinitions,
  ...hostComputerToolDefinitions,
  ...hostHandoffToolDefinitions,
  ...personaToolDefinitions,
  ...personaLearningToolDefinitions,
];

export type TaskAddInput = z.infer<typeof taskAddInputSchema>;
export type TaskListInput = z.infer<typeof taskListInputSchema>;
export type TaskBoardInput = z.infer<typeof taskBoardInputSchema>;
export type TaskPeriodInput = z.infer<typeof taskPeriodListInputSchema>;
export type TaskUpdateInput = z.infer<typeof taskUpdateInputSchema>;
export type TaskVocabularySetInput = z.infer<typeof taskVocabularySetInputSchema>;
export type TaskLabelVocabulary = z.infer<typeof taskLabelVocabularySchema>;
export type LeaveListInput = z.infer<typeof leaveListInputSchema>;
export type LeaveBalanceInput = z.infer<typeof leaveBalanceInputSchema>;
export type LeaveRequestInput = z.infer<typeof leaveRequestInputSchema>;
export type LeaveDecideInput = z.infer<typeof leaveDecideInputSchema>;
export type AttendanceListInput = z.infer<typeof attendanceListInputSchema>;
export type AttendanceAddInput = z.infer<typeof attendanceAddInputSchema>;
export type AttendanceUpdateInput = z.infer<typeof attendanceUpdateInputSchema>;
export type AttendanceDeleteInput = z.infer<typeof attendanceDeleteInputSchema>;
export type AttendanceWriteResult = z.infer<typeof attendanceWriteResultSchema>;

export function buildCapabilityToolCatalog(protocolVersion: string): CapabilityToolCatalog {
  return buildCapabilityCatalog(protocolVersion, capabilityToolDefinitions);
}

export function capabilityToolInputSchema(name: string): z.ZodType | undefined {
  return capabilityToolDefinitions.find((definition) => definition.name === name)?.inputSchema;
}

export function capabilityToolResultSchema(name: string): z.ZodType | undefined {
  return capabilityToolDefinitions.find((definition) => definition.name === name)?.result?.schema;
}
