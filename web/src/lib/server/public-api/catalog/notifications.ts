import { z } from 'zod';

import {
  CapabilityAnsweredBy,
  CapabilityEstimatedLatency,
  CapabilityModelVisibility,
  CapabilitySideEffect,
  ResourceEffectIdentity,
} from './protocol';

import { ResourceMutationEffect, type CapabilityToolDefinition } from './definition';

export const notificationCategories = [
  'message',
  'task',
  'attendance',
  'leave',
  'calendar',
  'mail',
] as const;

export type NotificationCategory = (typeof notificationCategories)[number];

const notificationCategorySchema = z.enum(notificationCategories);

export const attendanceReaches = ['everyone', 'teamAndSupervisors', 'team'] as const;

export type AttendanceReach = (typeof attendanceReaches)[number];

const attendanceReachSchema = z.enum(attendanceReaches);

const attendanceReachDescription =
  'Whose clocking in and out the requester is told about while attendance is on: everyone for the whole company, teamAndSupervisors for their own team and every supervisor above them, one supervisor\'s supervisor after another, and team for their own team alone.';

export const taskReaches = [...attendanceReaches, 'involved'] as const;

export type TaskReach = (typeof taskReaches)[number];

const taskReachSchema = z.enum(taskReaches);

const taskReachDescription =
  'Whose finished work the requester is told about while task is on, beyond the tasks they requested or take part in: everyone for the whole company, teamAndSupervisors for their own team and every supervisor above them, team for their own team alone, and involved for nobody else\'s.';

const categoryListDescription =
  'The kinds of thing a person is told about: message for something somebody wrote them, task for work assigned to them, attendance for their own clock, leave for the requests colleagues send, calendar for an event about to start, and mail for a new message in a connected mailbox.';

export const notificationSettingsGetInputSchema = z.strictObject({});

export const notificationSettingsSetInputSchema = z.strictObject({
  turnOn: z.array(notificationCategorySchema).describe(`The categories to start being told about. ${categoryListDescription}`).optional(),
  turnOff: z.array(notificationCategorySchema).describe('The categories to stop being told about. A category named in neither list keeps the setting it has.').optional(),
  attendanceReach: attendanceReachSchema.describe(`${attendanceReachDescription} Left out, it keeps the reach it has.`).optional(),
  taskReach: taskReachSchema.describe(`${taskReachDescription} Left out, it keeps the reach it has.`).optional(),
});

export const notificationSettingsSetInputIntentSchema = notificationSettingsSetInputSchema;

export const notificationSettingsResultSchema = z.strictObject({
  categories: z.array(z.strictObject({
    category: z.string(),
    isOn: z.boolean(),
    isChoosable: z.boolean(),
  })),
  attendanceReach: attendanceReachSchema,
  taskReach: taskReachSchema,
  mutedConversationIDs: z.array(z.string()),
});

const conversationIDSchema = z.string()
  .min(1)
  .max(256)
  .describe('The exact id of the conversation, as a message tool answers it. A conversation has no name to approximate, so this is the id itself and nothing else.');

export const conversationMuteInputSchema = z.strictObject({
  conversationID: conversationIDSchema,
});

export const conversationMuteInputIntentSchema = z.strictObject({});

export const conversationMuteResultSchema = z.strictObject({
  conversationID: z.string(),
  isMuted: z.boolean(),
  mutedConversationIDs: z.array(z.string()),
});

export const notificationTestSendInputSchema = z.strictObject({});

export const notificationTestSendResultSchema = z.strictObject({
  reachedCount: z.number().int().describe("How many of the requester's devices took it. Zero when no device of theirs has notifications turned on."),
});

export const notificationToolDefinitions: CapabilityToolDefinition[] = [
  {
    name: 'notification_settings_get',
    namespace: 'notification',
    answeredBy: CapabilityAnsweredBy.Record,
    privacyClass: 'user_notification',
    policyResource: 'tool:notification_settings_get',
    description: `The notification settings: what the requester is told about, category by category, and the conversations they have muted. ${categoryListDescription} A category the requester may not choose is answered with isChoosable false, so a change to it would be refused. ${attendanceReachDescription} ${taskReachDescription}`,
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Low,
    inputSchema: notificationSettingsGetInputSchema,
    result: { schema: notificationSettingsResultSchema, effects: [] },
    sideEffect: CapabilitySideEffect.Read,
  },
  {
    name: 'notification_settings_set',
    namespace: 'notification',
    answeredBy: CapabilityAnsweredBy.Record,
    privacyClass: 'user_notification',
    policyResource: 'tool:notification_settings_set',
    description: 'Change the notification settings: which categories of notice the requester is told about at all, whose clocking in and out reaches them, whose finished work reaches them, and which conversations are muted. This is the standing preference, not one arriving reminder: a repeating alert the requester set up is stopped with schedule_cancel. Only the categories and the reaches the call names change, and the whole setting is answered back. A category the requester may not choose is refused by name rather than quietly dropped.',
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Medium,
    inputSchema: notificationSettingsSetInputSchema,
    inputIntentSchema: notificationSettingsSetInputIntentSchema,
    result: { schema: notificationSettingsResultSchema, effects: [{ objectType: 'notification_settings', effect: ResourceMutationEffect.Updated, effectIdentity: ResourceEffectIdentity.Singleton }] },
    sideEffect: CapabilitySideEffect.WorkspaceWrite,
  },
  {
    name: 'conversation_mute',
    namespace: 'notification',
    answeredBy: CapabilityAnsweredBy.Record,
    privacyClass: 'user_notification',
    policyResource: 'tool:conversation_mute',
    description: 'Stop telling the requester about a conversation. The messages keep arriving; the requester is not notified of them. This is the requester\'s own, and it changes nothing for anybody else in the conversation.',
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Medium,
    inputSchema: conversationMuteInputSchema,
    inputIntentSchema: conversationMuteInputIntentSchema,
    result: { schema: conversationMuteResultSchema, effects: [{ objectType: 'conversation', effect: ResourceMutationEffect.Updated, resultField: 'conversationID', effectIdentity: ResourceEffectIdentity.ID }] },
    sideEffect: CapabilitySideEffect.WorkspaceWrite,
  },
  {
    name: 'conversation_unmute',
    namespace: 'notification',
    answeredBy: CapabilityAnsweredBy.Record,
    privacyClass: 'user_notification',
    policyResource: 'tool:conversation_unmute',
    description: 'Tell the requester about a conversation again. Read notification_settings_get for the conversations that are muted now.',
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Medium,
    inputSchema: conversationMuteInputSchema,
    inputIntentSchema: conversationMuteInputIntentSchema,
    result: { schema: conversationMuteResultSchema, effects: [{ objectType: 'conversation', effect: ResourceMutationEffect.Updated, resultField: 'conversationID', effectIdentity: ResourceEffectIdentity.ID }] },
    sideEffect: CapabilitySideEffect.WorkspaceWrite,
  },
  {
    name: 'notification_test_send',
    namespace: 'notification',
    answeredBy: CapabilityAnsweredBy.Record,
    privacyClass: 'user_notification',
    policyResource: 'tool:notification_test_send',
    description: "Send a test notification to the requester's own devices, to check that notifications reach them. Its wording is fixed and says that it is a test; it reaches nobody else.",
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Medium,
    modelVisibility: CapabilityModelVisibility.Hidden,
    inputSchema: notificationTestSendInputSchema,
    result: { schema: notificationTestSendResultSchema, effects: [] },
    sideEffect: CapabilitySideEffect.ExternalSend,
    approval: { required: false, because: "It reaches only the requester's own devices, in wording nobody chooses." },
  },
];

export type NotificationTestSendResult = z.infer<typeof notificationTestSendResultSchema>;
export type NotificationSettingsResult = z.infer<typeof notificationSettingsResultSchema>;
export type ConversationMuteResult = z.infer<typeof conversationMuteResultSchema>;
