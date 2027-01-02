import { z } from 'zod';

import { channelHintSchema } from './channel';
import { ResourceMutationEffect, type CapabilityToolDefinition } from './definition';
import { messengerPersonSchema } from './message-reading';
import { CapabilityAnsweredBy, CapabilityEstimatedLatency, CapabilitySideEffect, ResourceEffectIdentity } from './protocol';

export enum ChannelWebhookToolName {
  List = 'channel_webhook_list',
  Delete = 'channel_webhook_delete',
}

export const longestWebhookName = 64;

export const channelWebhookListInputSchema = z.strictObject({
  channelHint: channelHintSchema,
});

export const channelWebhookDeleteInputSchema = z.strictObject({
  channelHint: channelHintSchema,
  webhookHint: z.string().min(1).describe('The webhook\'s exact name in that channel, or its webhookID from channel_webhook_list.'),
});

export const channelWebhookSchema = z.strictObject({
  webhookID: z.string().min(1),
  channelID: z.string().min(1),
  name: z.string().min(1),
  holder: messengerPersonSchema.describe('Who took the address in use, and so knows it.').optional(),
  hasHolderLeft: z.boolean().describe('Whether the holder left the company. The webhook still works, so a manager of the channel may want to replace its address.'),
  createdAt: z.string(),
  lastUsedAt: z.string().describe('When a service last called its address. Absent when none has.').optional(),
});

export const channelWebhookListResultSchema = z.strictObject({
  count: z.number().int().nonnegative(),
  webhooks: z.array(channelWebhookSchema),
});

export type ChannelWebhook = z.infer<typeof channelWebhookSchema>;

const whoManages = 'Only an owner or an admin of the channel may do this.';

function channelWebhookTool(
  name: ChannelWebhookToolName,
  description: string,
  inputSchema: z.ZodObject,
  resultSchema: z.ZodType,
  sideEffect: CapabilitySideEffect,
  effect?: ResourceMutationEffect,
): CapabilityToolDefinition {
  return {
    name,
    namespace: 'channel',
    answeredBy: CapabilityAnsweredBy.Record,
    privacyClass: 'platform_message',
    policyResource: `tool:${name}`,
    description,
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Medium,
    inputSchema,
    ...(effect ? { inputIntentSchema: inputSchema.partial() } : {}),
    result: {
      schema: resultSchema,
      effects: effect ? [{ objectType: 'channel_webhook', effect, resultField: 'webhookID', effectIdentity: ResourceEffectIdentity.ID }] : [],
    },
    sideEffect,
  };
}

export const channelWebhookToolDefinitions: CapabilityToolDefinition[] = [
  channelWebhookTool(ChannelWebhookToolName.List,
    `The webhooks of a channel. Each is an address an outside service, such as a deploy or an error monitor, posts messages to that one channel with. ${whoManages} A person makes a webhook in the channel's details in the app, where its address is shown once; no tool makes one or answers an address.`,
    channelWebhookListInputSchema, channelWebhookListResultSchema, CapabilitySideEffect.Read),
  channelWebhookTool(ChannelWebhookToolName.Delete,
    `Delete a webhook, so its address takes no more posts. Messages it already wrote stay. A deleted address never works again. ${whoManages}`,
    channelWebhookDeleteInputSchema, channelWebhookSchema, CapabilitySideEffect.Destructive, ResourceMutationEffect.Deleted),
];
