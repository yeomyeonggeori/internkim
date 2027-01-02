import { z } from 'zod';

import {
  CapabilityAnsweredBy,
  CapabilityEstimatedLatency,
  CapabilitySideEffect,
  ResourceEffectIdentity,
} from './protocol';
import { messengerPersonSchema } from './message-reading';
import { describePersonHint, describePersonHints } from './person-hint';
import { ResourceMutationEffect, type CapabilityToolDefinition } from './definition';

export enum ChannelToolName {
  List = 'channel_list',
  Get = 'channel_get',
  Add = 'channel_add',
  Join = 'channel_join',
  Leave = 'channel_leave',
  Update = 'channel_update',
  Delete = 'channel_delete',
  Archive = 'channel_archive',
  Restore = 'channel_restore',
  MemberAdd = 'channel_member_add',
  MemberDelete = 'channel_member_delete',
  OwnerAdd = 'channel_owner_add',
  OwnerUpdate = 'channel_owner_update',
}

export enum ChannelVisibility {
  Open = 'open',
  Private = 'private',
}

export const describeChannelVisibility = 'open is found and joined by anyone in the company; private only by being added.';

export const channelHintSchema = z.string()
  .min(1)
  .describe('The exact channel ID, or the channel\'s CURRENT name as the messenger shows it, with or without #. Never a new or intended name.');

const personHintsSchema = z.array(z.string().min(1)).min(1).max(50);

export const channelAddInputSchema = z.strictObject({
  name: z.string().min(1).describe('The new channel\'s name.'),
  visibility: z.enum(ChannelVisibility).describe('open lets anyone in the company find and join it, and takes the assistant in; private holds only the people added.'),
  description: z.string().describe('What the channel is for, shown under its name.').optional(),
  personHints: personHintsSchema.describe(describePersonHints('Members to add besides the requester, who joins as its owner')).optional(),
});

export const channelUpdateInputSchema = z.strictObject({
  channelHint: channelHintSchema,
  name: z.string().min(1).describe('The name the channel is to have from now on. Omit to keep its name.').optional(),
  visibility: z.enum(ChannelVisibility).describe('open lets anyone in the company find and join it; private hides it from everyone not already in it. Omit to keep its visibility. Name at least one of name and visibility.').optional(),
});

export const channelHintInputSchema = z.strictObject({
  channelHint: channelHintSchema,
});

export const archivedChannelHintInputSchema = z.strictObject({
  channelHint: z.string()
    .min(1)
    .describe('The exact channel ID, or the name the archived channel had when it was archived, with or without #.'),
});

export const channelMembersInputSchema = z.strictObject({
  channelHint: channelHintSchema,
  personHints: personHintsSchema.describe(describePersonHints('The members to add')),
});

export const channelMemberInputSchema = z.strictObject({
  channelHint: channelHintSchema,
  personHint: z.string().min(1).describe(describePersonHint('One company member')),
});

const channelResultSchema = z.strictObject({
  channelID: z.string().min(1),
  channelName: z.string(),
  notAddedPeople: z.array(z.strictObject({ personID: z.string(), name: z.string() })).describe('The people named who were not added; the messenger refused them.').optional(),
});

export const channelListInputSchema = z.strictObject({
  includeArchived: z.boolean().describe('true also lists archived channels: every one to an administrator, to others those they own.').optional(),
  limit: z.number().int().min(1).max(100).describe('Maximum channels to return. Defaults to 50.').optional(),
  cursor: z.string().describe('Pagination cursor from a previous channel_list result. Omit on the first call.').optional(),
});

const listedChannelSchema = z.strictObject({
  channelID: z.string().min(1),
  name: z.string(),
  isMember: z.boolean().describe('Whether the requester is in the channel. One they are not in is open for them to join, unless it is archived.'),
  visibility: z.enum(ChannelVisibility).describe(describeChannelVisibility).optional(),
  description: z.string().describe('What the channel is for.').optional(),
  archivedAt: z.string().describe('When it was archived, as an ISO 8601 time. Absent for a channel in use.').optional(),
  archivedByName: z.string().describe('Who archived it.').optional(),
});

const channelListResultSchema = z.strictObject({
  channels: z.array(listedChannelSchema),
  totalCount: z.number().int().nonnegative().describe('How many channels the requester can see in all.'),
  nextCursor: z.string().describe('Present only when more channels remain; pass it as cursor to read them.').optional(),
});

const channelListTool: CapabilityToolDefinition = {
  name: ChannelToolName.List,
  namespace: 'channel',
  answeredBy: CapabilityAnsweredBy.Company,
  privacyClass: 'platform_message',
  policyResource: `tool:${ChannelToolName.List}`,
  description: 'The channels the requester can see in the company messenger, by exact ID and current name: the ones they are in and the open ones they could join. Call this when a channel\'s exact name is not known before message_send, message_search or channel_join. A nextCursor means more channels remain; read them before concluding a channel does not exist.',
  version: '1',
  estimatedLatency: CapabilityEstimatedLatency.Medium,
  inputSchema: channelListInputSchema,
  result: { schema: channelListResultSchema, effects: [] },
  sideEffect: CapabilitySideEffect.Read,
};

enum ChannelRole {
  Owner = 'owner',
  Admin = 'admin',
  Member = 'member',
}

const channelRoleSchema = z.enum(ChannelRole);

const channelGetResultSchema = z.strictObject({
  channelID: z.string().min(1),
  name: z.string(),
  description: z.string().describe('What the channel is for.').optional(),
  visibility: z.enum(ChannelVisibility).describe(describeChannelVisibility),
  isMember: z.boolean(),
  ownRole: channelRoleSchema.describe('The requester\'s own role. Absent when they are not in the channel.').optional(),
  members: z.array(messengerPersonSchema.extend({ role: channelRoleSchema })).describe('Everyone in the channel, owners first. Absent when the requester is not in it.').optional(),
  circle: z.strictObject({
    circleID: z.string().min(1),
    name: z.string().optional(),
  }).describe('The circle whose channel this is. Its members are the circle\'s, and channel_member_add and channel_member_delete do not change them.').optional(),
});

const channelGetTool: CapabilityToolDefinition = {
  name: ChannelToolName.Get,
  namespace: 'channel',
  answeredBy: CapabilityAnsweredBy.Company,
  privacyClass: 'platform_message',
  policyResource: `tool:${ChannelToolName.Get}`,
  description: 'Who is in one channel the requester can see, who owns it, what the requester\'s own role is, what the channel is for, and which circle it belongs to.',
  version: '1',
  estimatedLatency: CapabilityEstimatedLatency.Medium,
  inputSchema: channelHintInputSchema,
  result: { schema: channelGetResultSchema, effects: [] },
  sideEffect: CapabilitySideEffect.Read,
};

function channelEffect(effect: ResourceMutationEffect) {
  return [{ objectType: 'channel', effect, resultField: 'channelID', effectIdentity: ResourceEffectIdentity.ID }];
}

function channelTool(
  name: ChannelToolName,
  description: string,
  inputSchema: z.ZodObject,
  effect: ResourceMutationEffect,
  sideEffect: CapabilitySideEffect,
): CapabilityToolDefinition {
  return {
    name,
    namespace: 'channel',
    answeredBy: CapabilityAnsweredBy.Company,
    privacyClass: 'platform_message',
    policyResource: `tool:${name}`,
    description,
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Medium,
    inputSchema,
    inputIntentSchema: inputSchema.partial(),
    result: { schema: channelResultSchema, effects: channelEffect(effect) },
    sideEffect,
  };
}

const asTheRequester = 'It is done as the requester, exactly as their messenger screen does it, and refused for the same reasons.';
const ownersOnly = 'Only an owner of the channel may do this.';
const ownersOrChannelAdministrators = 'Only an owner or an admin of the channel may do this.';
const ownersOrAdministrators = 'Only an owner of the channel or a company administrator may do this.';

export const channelToolDefinitions: CapabilityToolDefinition[] = [
  channelListTool,
  channelGetTool,
  channelTool(ChannelToolName.Add,
    `Create a group channel in the company messenger with the requester as its owner, and add the members named. ${asTheRequester}`,
    channelAddInputSchema, ResourceMutationEffect.Created, CapabilitySideEffect.ExternalWrite),
  channelTool(ChannelToolName.Join,
    `Join an open channel the requester is not in yet. ${asTheRequester}`,
    channelHintInputSchema, ResourceMutationEffect.Updated, CapabilitySideEffect.ExternalWrite),
  channelTool(ChannelToolName.Leave,
    `Leave a channel the requester is in. The only owner cannot leave; hand the channel over first with channel_owner_update. ${asTheRequester}`,
    channelHintInputSchema, ResourceMutationEffect.Updated, CapabilitySideEffect.ExternalWrite),
  channelTool(ChannelToolName.Update,
    `Rename a channel, make it open or private, or both. Its members stay; a channel made private is hidden from everyone not already in it. ${ownersOrChannelAdministrators} ${asTheRequester}`,
    channelUpdateInputSchema, ResourceMutationEffect.Updated, CapabilitySideEffect.ExternalWrite),
  channelTool(ChannelToolName.Delete,
    `Permanently delete a channel for everyone in it. Only an owner of the channel may do this; an archived channel may also be deleted by a company administrator. ${asTheRequester} This action is irreversible.`,
    channelHintInputSchema, ResourceMutationEffect.Deleted, CapabilitySideEffect.Destructive),
  channelTool(ChannelToolName.Archive,
    `Archive a channel the requester is in: it leaves everyone's channel list and keeps its messages, and channel_restore brings it back. Use this, never channel_delete, when asked to archive, put away or close a channel. ${ownersOrAdministrators} ${asTheRequester}`,
    channelHintInputSchema, ResourceMutationEffect.Updated, CapabilitySideEffect.ExternalWrite),
  channelTool(ChannelToolName.Restore,
    `Bring an archived channel back for its members, with its messages. ${ownersOrAdministrators} ${asTheRequester}`,
    archivedChannelHintInputSchema, ResourceMutationEffect.Updated, CapabilitySideEffect.ExternalWrite),
  channelTool(ChannelToolName.MemberAdd,
    `Add company members to a channel the requester is in. ${asTheRequester}`,
    channelMembersInputSchema, ResourceMutationEffect.Updated, CapabilitySideEffect.ExternalSend),
  channelTool(ChannelToolName.MemberDelete,
    `Remove one member from a channel. ${ownersOnly} An owner cannot be removed. ${asTheRequester}`,
    channelMemberInputSchema, ResourceMutationEffect.Updated, CapabilitySideEffect.ExternalWrite),
  channelTool(ChannelToolName.OwnerAdd,
    `Make a member of a channel a co-owner beside the requester. ${ownersOnly} ${asTheRequester}`,
    channelMemberInputSchema, ResourceMutationEffect.Updated, CapabilitySideEffect.ExternalWrite),
  channelTool(ChannelToolName.OwnerUpdate,
    `Hand a channel over: the person named becomes its owner and the requester stays as a plain member, which only another owner can undo. ${ownersOnly} ${asTheRequester}`,
    channelMemberInputSchema, ResourceMutationEffect.Updated, CapabilitySideEffect.Destructive),
];
