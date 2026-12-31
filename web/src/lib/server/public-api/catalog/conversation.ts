import { z } from 'zod';

import { CapabilityAnsweredBy, CapabilityEstimatedLatency, CapabilitySideEffect } from './protocol';
import { ChannelVisibility, describeChannelVisibility } from './channel';
import type { CapabilityToolDefinition } from './definition';

export enum ConversationToolName {
  List = 'conversation_list',
}

export enum ListedConversationKind {
  Agent = 'agent',
  Person = 'person',
  Channel = 'channel',
}

export const conversationListInputSchema = z.strictObject({
  includeHidden: z.boolean().describe('true also lists the conversations the requester hid, and those with somebody who has left the company, which can only be read.').optional(),
  limit: z.number().int().min(1).max(100).describe('Maximum conversations to return. Defaults to 30.').optional(),
  cursor: z.string().describe('Pagination cursor from a previous conversation_list result. Omit on the first call.').optional(),
});

const listedConversationSchema = z.strictObject({
  conversationID: z.string().min(1),
  kind: z.enum(ListedConversationKind),
  name: z.string(),
  personID: z.string().min(1).describe('The colleague on the other side. Present only for kind person, and absent there when they have left the company.').optional(),
  visibility: z.enum(ChannelVisibility).describe(`${describeChannelVisibility} Present only for kind channel.`).optional(),
  description: z.string().describe('What the channel is for.').optional(),
  unreadCount: z.number().int().nonnegative().describe('How many messages from others are unread. A long backlog is not counted to its end, so there may be more.').optional(),
  isHidden: z.boolean().describe('true for one the requester hid. conversation_reveal shows it again.').optional(),
  lastMessageAt: z.string().describe('When the newest message arrived, as an ISO 8601 time. Absent for a conversation without one.').optional(),
});

const conversationListResultSchema = z.strictObject({
  conversations: z.array(listedConversationSchema),
  totalCount: z.number().int().nonnegative().describe('How many conversations could be listed before limit applied.'),
  nextCursor: z.string().describe('Present only when more conversations remain; pass it as cursor to read them.').optional(),
});

const conversationListTool: CapabilityToolDefinition = {
  name: ConversationToolName.List,
  namespace: 'message',
  answeredBy: CapabilityAnsweredBy.Company,
  privacyClass: 'platform_message',
  policyResource: `tool:${ConversationToolName.List}`,
  description: 'The requester\'s recent messenger conversations that message_send can reach, newest first. Send to a person with targetType directMessage and personHint set to their personID, to a channel with targetType channel and its conversationID as channelID, and to the agent with targetType directMessage and no personHint. A nextCursor means more conversations remain.',
  version: '1',
  estimatedLatency: CapabilityEstimatedLatency.Medium,
  inputSchema: conversationListInputSchema,
  result: { schema: conversationListResultSchema, effects: [] },
  sideEffect: CapabilitySideEffect.Read,
};

export const conversationToolDefinitions: CapabilityToolDefinition[] = [conversationListTool];
