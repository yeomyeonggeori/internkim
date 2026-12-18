import { z } from 'zod';

import {
  CapabilityAnsweredBy,
  CapabilityEstimatedLatency,
  CapabilityModelVisibility,
  CapabilitySideEffect,
  ResourceEffectIdentity,
} from './protocol';
import { ResourceMutationEffect, type CapabilityToolDefinition } from './definition';
import { listCursorSchema, listLimitSchema, listNextCursorSchema, listTotalCountSchema } from './list-page';
import {
  blockedMemberSchema,
  messageReportSchema,
  reportCommentMaximumLength,
  reportDecisions,
  reportReasons,
  reportStatuses,
  reportedKinds,
} from '$lib/messenger/report-and-block-contract';

export const messageReportedDeleteToolName = 'message_reported_delete';

const whatAReportIs = 'A report is a member telling the company administrators about a message, an agent answer or a person in a conversation.';

const memberIDSchema = z.string().trim().min(1).describe('The exact id of a member of the company.');

export const conversationReportAddInputSchema = z.strictObject({
  reportedKind: z.enum(reportedKinds).describe('member for the person themself; message or agent for a message, which is recorded as an agent answer when the company host says the agent wrote it.'),
  conversationID: z.string().trim().min(1).max(256).describe('The exact id of the conversation the report comes from.'),
  messageID: z.string().trim().min(1).max(256).describe('The exact id of the reported message. Given for message and agent, never for member.').optional(),
  reportedMemberID: memberIDSchema.describe('The reported person. Given for member, never for message or agent, whose author the company host names.').optional(),
  reason: z.enum(reportReasons).describe('abuse, sexual, dangerous or other.'),
  comment: z.string().trim().max(reportCommentMaximumLength).describe('What the reporter adds in their own words. Optional.').optional(),
}).superRefine((input, context) => {
  const namesAMessage = input.reportedKind !== 'member';
  if (namesAMessage && input.messageID === undefined) {
    context.addIssue({ code: 'custom', path: ['messageID'], message: `a report of a ${input.reportedKind} names the message by messageID` });
  }
  if (!namesAMessage && input.messageID !== undefined) {
    context.addIssue({ code: 'custom', path: ['messageID'], message: 'a report of a member names no message' });
  }
  const namesAMember = input.reportedKind === 'member';
  if (namesAMember && input.reportedMemberID === undefined) {
    context.addIssue({ code: 'custom', path: ['reportedMemberID'], message: 'a report of a member names them by reportedMemberID' });
  }
  if (!namesAMember && input.reportedMemberID !== undefined) {
    context.addIssue({ code: 'custom', path: ['reportedMemberID'], message: `a report of a ${input.reportedKind} names no member; the company host says who wrote the message` });
  }
});

export const conversationReportAddResultSchema = z.strictObject({
  reportID: z.string(),
});

export const conversationReportListInputSchema = z.strictObject({
  status: z.enum(reportStatuses).describe('pending for the reports nobody has resolved, resolved for the ones an administrator has.'),
  limit: listLimitSchema('reports').optional(),
  cursor: listCursorSchema('conversation_report_list').optional(),
});

export const conversationReportListResultSchema = z.strictObject({
  reports: z.array(messageReportSchema),
  totalCount: listTotalCountSchema('reports'),
  nextCursor: listNextCursorSchema('reports').optional(),
});

export const conversationReportUpdateInputSchema = z.strictObject({
  reportID: z.string().trim().min(1).describe('The exact id of a report from conversation_report_list.'),
  resolution: z.enum(reportDecisions).describe('removed or dismissed for a report of a message or an agent answer, acknowledged for a report of a member.'),
});

export const conversationReportUpdateResultSchema = z.strictObject({
  reportID: z.string(),
  resolution: z.enum(reportDecisions),
  resolvedAt: z.string(),
});

export const messageReportedDeleteInputSchema = z.strictObject({
  conversationID: z.string().trim().min(1).max(256).describe('The exact id of the conversation the reported message is in.'),
  messageID: z.string().trim().min(1).max(256).describe('The exact id of the reported message.'),
  personHint: z.string().trim().min(1).max(256).describe('The email address of the member who wrote the message, while they are still a member; omit it when the assistant wrote the message.').optional(),
  authorKey: z.string().trim().min(1).max(256).describe('The messenger key the company host named as the author when the message was reported; given for a message a member wrote, omitted when the assistant wrote it.').optional(),
});

export const messageReportedDeleteResultSchema = z.strictObject({
  channelID: z.string(),
  eventID: z.string(),
  alreadyGone: z.boolean(),
});

export const conversationBlockMemberInputSchema = z.strictObject({
  memberID: memberIDSchema,
});

export const conversationBlockAddResultSchema = z.strictObject({
  blockedMemberID: z.string(),
});

export const conversationBlockDeleteResultSchema = z.strictObject({
  unblockedMemberID: z.string(),
});

export const conversationBlockListInputSchema = z.strictObject({
  limit: listLimitSchema('blocked members').optional(),
  cursor: listCursorSchema('conversation_block_list').optional(),
});

export const conversationBlockListResultSchema = z.strictObject({
  blockedMembers: z.array(blockedMemberSchema),
  totalCount: listTotalCountSchema('blocked members'),
  nextCursor: listNextCursorSchema('blocked members').optional(),
});

export const reportAndBlockToolDefinitions: CapabilityToolDefinition[] = [
  {
    name: 'conversation_report_add',
    namespace: 'message',
    answeredBy: CapabilityAnsweredBy.Record,
    privacyClass: 'platform_message',
    policyResource: 'tool:conversation_report_add',
    description: `Add a report from a conversation: a message, an agent answer or a person, with a reason and an optional comment. ${whatAReportIs} A reported message is read from the company host as the requester sees it, so its text, author and whether the agent wrote it are what the conversation holds; a reported person is the other side of the requester's direct conversation named. The administrators are told a report came in, without the reporter's name. A message is reported once by each member, and a person once by each member while that report is pending.`,
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Low,
    modelVisibility: CapabilityModelVisibility.Hidden,
    inputSchema: conversationReportAddInputSchema,
    result: { schema: conversationReportAddResultSchema, effects: [{ objectType: 'message_report', effect: ResourceMutationEffect.Created, resultField: 'reportID', effectIdentity: ResourceEffectIdentity.ID }] },
    sideEffect: CapabilitySideEffect.WorkspaceWrite,
  },
  {
    name: 'conversation_report_list',
    namespace: 'message',
    answeredBy: CapabilityAnsweredBy.Record,
    privacyClass: 'platform_message',
    policyResource: 'tool:conversation_report_list',
    description: `List the reports from conversations, pending or resolved, newest first, with who reported and who was reported. ${whatAReportIs} Only an administrator lists them, and an administrator does not see a report about themself while the company has another administrator.`,
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Low,
    modelVisibility: CapabilityModelVisibility.Hidden,
    inputSchema: conversationReportListInputSchema,
    result: { schema: conversationReportListResultSchema, effects: [] },
    sideEffect: CapabilitySideEffect.Read,
  },
  {
    name: 'conversation_report_update',
    namespace: 'message',
    answeredBy: CapabilityAnsweredBy.Record,
    privacyClass: 'platform_message',
    policyResource: 'tool:conversation_report_update',
    description: `Update a pending report from a conversation with what an administrator decided: removed or dismissed for a message or an agent answer, acknowledged for a person. ${whatAReportIs} Removed deletes the reported message from its conversation first and records the decision only once it is gone. Only an administrator updates one, once.`,
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Low,
    modelVisibility: CapabilityModelVisibility.Hidden,
    inputSchema: conversationReportUpdateInputSchema,
    result: { schema: conversationReportUpdateResultSchema, effects: [{ objectType: 'message_report', effect: ResourceMutationEffect.Updated, resultField: 'reportID', effectIdentity: ResourceEffectIdentity.ID }] },
    sideEffect: CapabilitySideEffect.WorkspaceWrite,
  },
  {
    name: messageReportedDeleteToolName,
    namespace: 'message',
    answeredBy: CapabilityAnsweredBy.Company,
    privacyClass: 'platform_message',
    policyResource: `tool:${messageReportedDeleteToolName}`,
    description: 'Deletes one reported message from a conversation as a company administrator, whoever wrote it, a member or the assistant. Only an administrator may. Deleted messages cannot be brought back.',
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.High,
    modelVisibility: CapabilityModelVisibility.Hidden,
    inputSchema: messageReportedDeleteInputSchema,
    result: { schema: messageReportedDeleteResultSchema, effects: [{ objectType: 'message', effect: ResourceMutationEffect.Deleted, resultField: 'eventID', effectIdentity: ResourceEffectIdentity.ID }] },
    sideEffect: CapabilitySideEffect.Destructive,
  },
  {
    name: 'conversation_block_add',
    namespace: 'message',
    answeredBy: CapabilityAnsweredBy.Record,
    privacyClass: 'user_preference',
    policyResource: 'tool:conversation_block_add',
    description: 'Block a colleague in conversations: add them to the requester\'s own blocked members. Blocking a member already blocked changes nothing. Nobody else sees the requester\'s blocks.',
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Low,
    modelVisibility: CapabilityModelVisibility.Hidden,
    inputSchema: conversationBlockMemberInputSchema,
    result: { schema: conversationBlockAddResultSchema, effects: [{ objectType: 'member_block', effect: ResourceMutationEffect.Created, resultField: 'blockedMemberID', effectIdentity: ResourceEffectIdentity.ID }] },
    sideEffect: CapabilitySideEffect.WorkspaceWrite,
  },
  {
    name: 'conversation_block_delete',
    namespace: 'message',
    answeredBy: CapabilityAnsweredBy.Record,
    privacyClass: 'user_preference',
    policyResource: 'tool:conversation_block_delete',
    description: 'Delete a block the requester set on a colleague in conversations, so they are no longer blocked. Deleting a block that is not there changes nothing.',
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Low,
    modelVisibility: CapabilityModelVisibility.Hidden,
    inputSchema: conversationBlockMemberInputSchema,
    result: { schema: conversationBlockDeleteResultSchema, effects: [{ objectType: 'member_block', effect: ResourceMutationEffect.Deleted, resultField: 'unblockedMemberID', effectIdentity: ResourceEffectIdentity.ID }] },
    sideEffect: CapabilitySideEffect.WorkspaceWrite,
  },
  {
    name: 'conversation_block_list',
    namespace: 'message',
    answeredBy: CapabilityAnsweredBy.Record,
    privacyClass: 'user_preference',
    policyResource: 'tool:conversation_block_list',
    description: 'List the colleagues the requester blocked in conversations, newest block first. Each block is the requester\'s own.',
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Low,
    modelVisibility: CapabilityModelVisibility.Hidden,
    inputSchema: conversationBlockListInputSchema,
    result: { schema: conversationBlockListResultSchema, effects: [] },
    sideEffect: CapabilitySideEffect.Read,
  },
];

export type ConversationReportAddInput = z.infer<typeof conversationReportAddInputSchema>;
export type ConversationReportAddResult = z.infer<typeof conversationReportAddResultSchema>;
export type ConversationReportListInput = z.infer<typeof conversationReportListInputSchema>;
export type ConversationReportListResult = z.infer<typeof conversationReportListResultSchema>;
export type ConversationReportUpdateInput = z.infer<typeof conversationReportUpdateInputSchema>;
export type ConversationReportUpdateResult = z.infer<typeof conversationReportUpdateResultSchema>;
export type MessageReportedDeleteInput = z.infer<typeof messageReportedDeleteInputSchema>;
export type ConversationBlockMemberInput = z.infer<typeof conversationBlockMemberInputSchema>;
export type ConversationBlockAddResult = z.infer<typeof conversationBlockAddResultSchema>;
export type ConversationBlockDeleteResult = z.infer<typeof conversationBlockDeleteResultSchema>;
export type ConversationBlockListInput = z.infer<typeof conversationBlockListInputSchema>;
export type ConversationBlockListResult = z.infer<typeof conversationBlockListResultSchema>;
