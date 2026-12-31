import { z } from 'zod';

import {
  CapabilityAnsweredBy,
  CapabilityEstimatedLatency,
  CapabilityModelVisibility,
  CapabilitySideEffect,
  ResourceEffectIdentity,
} from './protocol';
import { attachedFileNaming, attachmentsSchema } from './attachments';
import { callAgainUntilReady, downloadableFileResultSchema, downloadAddressLifetime } from './downloadable-file';

import { ResourceMutationEffect, type CapabilityToolDefinition } from './definition';

const mailConnectionStartInputSchema = z.strictObject({});

const mailConnectionStartInputIntentSchema = z.strictObject({});

const mailConnectionStatusInputSchema = z.strictObject({
  checkSignIn: z.boolean().describe('Set to true to sign in to the mail servers now and answer canSignIn.').optional(),
});

const mailConnectionUpdateObjectSchema = z.strictObject({
  displayName: z.string().trim().max(256).describe("The name shown beside the requester's address in From. An empty string shows the address alone.").optional(),
  defaultMailbox: z.string().trim().min(1).max(256).describe('The folder the mail page opens on and new mail is announced from, by the exact name mail_mailbox_list gives it.').optional(),
  sentMailbox: z.string().trim().min(1).max(256).describe('The folder a copy of each sent message is saved to, by the exact name mail_mailbox_list gives it.').optional(),
});

export const mailConnectionUpdateInputSchema = mailConnectionUpdateObjectSchema
  .refine((document) => Object.keys(document).length > 0, 'Name at least one field to change.')
  .meta({ minProperties: 1 });

const mailConnectionUpdateInputIntentSchema = mailConnectionUpdateObjectSchema;

const mailMailboxListInputSchema = z.strictObject({});

const mailMessageListInputSchema = z.strictObject({
  cursor: z.string().describe("Pagination cursor from a previous list response. Omit on the first call.").optional(),
  limit: z.int().min(1).max(50).describe("Maximum number of messages to return, at most 50. Defaults to 20.").optional(),
  mailbox: z.string().describe("IMAP mailbox folder to list, e.g. 'INBOX', 'Sent', 'Archive'. Defaults to INBOX when omitted.").optional(),
  unreadOnly: z.boolean().describe("Set to true to answer only messages not yet read, newest first. A cursor from a page answers only the same setting.").optional(),
});

const mailMessageMarkInputSchema = z.strictObject({
  flagged: z.boolean().describe("Set to true to star/flag the message, false to remove the flag. Omit to leave the flagged state unchanged.").optional(),
  mailbox: z.string().describe("IMAP mailbox folder of the message, e.g. 'INBOX'. Must come from a prior list or search result."),
  seen: z.boolean().describe("Set to true to mark as read, false to mark as unread. Omit to leave the read state unchanged.").optional(),
  uid: z.string().describe("IMAP UID of the message to mark. Must come from a prior list or search result — never invent a UID."),
});

const mailMessageMarkInputIntentSchema = mailMessageMarkInputSchema.partial();

const mailMessageMoveInputSchema = z.strictObject({
  mailbox: z.string().describe("Current IMAP mailbox folder of the message, e.g. 'INBOX'. Must come from a prior list or search result."),
  targetMailbox: z.string().describe("Destination IMAP folder, e.g. 'Archive', 'Trash', 'Work/Projects'. The folder must already exist."),
  uid: z.string().describe("IMAP UID of the message to move. Must come from a prior list or search result — never invent a UID."),
});

const mailMessageMoveInputIntentSchema = mailMessageMoveInputSchema.partial();

const mailMessageReadInputSchema = z.strictObject({
  mailbox: z.string().describe("IMAP mailbox folder the message is in, e.g. 'INBOX'. Must come from a prior list or search result."),
  uid: z.string().describe("IMAP UID of the message to read. Must come from a prior mail_message_list or mail_message_search result — never invent a UID."),
});

const mailAttachmentReadInputSchema = z.strictObject({
  mailbox: z.string().describe("IMAP mailbox folder of the message, e.g. 'INBOX'."),
  messageUID: z.string().describe("The message's uid from a prior mail_message_list, mail_message_search or mail_message_read result."),
  partID: z.string().describe("partID of one entry in the attachments of the mail_message_read result, e.g. '2' or '1.2'."),
});

const mailMessageSearchInputSchema = z.strictObject({
  cursor: z.string().describe("Pagination cursor from a previous search response. Omit on the first call.").optional(),
  limit: z.int().min(1).max(50).describe("Maximum number of matching messages to return, at most 50. Defaults to 20.").optional(),
  mailbox: z.string().describe("IMAP mailbox folder to search, e.g. 'INBOX'. Defaults to all folders when omitted.").optional(),
  query: z.string().describe("Search terms matched against subject, sender, and body, e.g. 'invoice Q2 2026'. Required."),
  unreadOnly: z.boolean().describe("Set to true to answer only messages not yet read, newest first. A cursor from a page answers only the same setting.").optional(),
});

const mailMessageSendInputSchema = z.strictObject({
  attachments: attachmentsSchema.describe(`Files to attach, each named ${attachedFileNaming}. An image the html cites as cid:<its file name> shows inside the body instead of as a file.`).optional(),
  bcc: z.array(z.string()).describe("BCC recipient email addresses. Recipients cannot see each other.").optional(),
  cc: z.array(z.string()).describe("CC recipient email addresses.").optional(),
  fromName: z.string().describe("Name shown beside the requester's address in From. Omit it for the account's own display name.").optional(),
  headers: z.array(z.string()).describe("Extra header lines as 'Name: value', e.g. 'In-Reply-To: <id@example.com>' to answer within a thread. A header that sets the sender, recipients, subject, date, Message-ID or MIME structure is refused.").optional(),
  html: z.string().describe("HTML body. When text is omitted, a plain-text version is derived from it.").optional(),
  replyTo: z.array(z.string()).describe("Addresses replies go to instead of the sender.").optional(),
  subject: z.string().describe("Email subject line."),
  text: z.string().describe("Plain-text body, which the person approving the send reads. Give text, html, or both.").optional(),
  to: z.array(z.string()).describe("Primary recipient email addresses, e.g. [\"alice@example.com\"]. At least one required."),
});

const mailMessageSendInputIntentSchema = mailMessageSendInputSchema.partial();

const mailConnectionStartResultSchema = z.strictObject({
  status: z.literal("configuration_required"),
  provider: z.literal("manual"),
  setupURL: z.string().describe("Page where the requester enters their mail account. Share it with the requester."),
});

const mailConnectionStatusResultSchema = z.strictObject({
  email: z.string(),
  fromAddress: z.string(),
  displayName: z.string(),
  imapHost: z.string(),
  imapPort: z.int(),
  imapSecurity: z.string(),
  imapUsername: z.string(),
  smtpHost: z.string(),
  smtpPort: z.int(),
  smtpSecurity: z.string(),
  smtpUsername: z.string(),
  defaultMailbox: z.string(),
  sentMailbox: z.string(),
  isConfigured: z.boolean().describe("True when the account can read and send mail. When false, offer mail_connection_start."),
  hasIMAPPassword: z.boolean(),
  hasSMTPPassword: z.boolean(),
  canSignIn: z.boolean().describe('Whether both mail servers let the account in just now. Present only when checkSignIn asked.').optional(),
  signInFailure: z.string().describe('Why they did not. Present only when canSignIn is false.').optional(),
});

export const mailConnectionUpdateResultSchema = mailConnectionStatusResultSchema.omit({ canSignIn: true, signInFailure: true });

const mailMailboxListResultSchema = z.strictObject({
  mailboxes: z.array(
    z.strictObject({
      name: z.string().describe("IMAP folder name to pass as `mailbox` to the other mail tools."),
      displayName: z.string(),
      unseen: z.int(),
      total: z.int(),
    })
  ),
});

const mailMessageUIDSchema = z.int().describe("IMAP UID of the message. Pass it as a string, with its mailbox, to mail_message_read.");

const mailMessageSummarySchema = z.strictObject({
  uid: mailMessageUIDSchema,
  mailbox: z.string(),
  subject: z.string(),
  from: z.string(),
  date: z.string(),
  preview: z.string(),
  isRead: z.boolean(),
  hasAttachments: z.boolean().describe("True when the message carries a file other than an image its HTML body shows by Content-ID.").optional(),
});

const mailMessageListResultSchema = z.strictObject({
  messages: z.array(mailMessageSummarySchema),
  nextCursor: z.string().describe("Cursor for the next page. Empty when there are no more messages."),
  uidNext: z.int().optional(),
  uidValidity: z.int().optional(),
});

const mailAttachmentSchema = z.strictObject({
  partID: z.string().describe("IMAP part number to pass to mail_attachment_download or mail_attachment_read, e.g. '2' or '1.2'."),
  filename: z.string(),
  contentType: z.string(),
  size: z.int().describe("Bytes as the mail server reports the part, in its transfer encoding."),
  contentID: z.string().describe("Content-ID without angle brackets, which the HTML body cites as cid:<contentID>. Empty when the part has none."),
  isInline: z.boolean().describe("True when the part is meant to show inside the body rather than as a file."),
});

const mailMessageReadResultSchema = z.strictObject({
  uid: mailMessageUIDSchema,
  mailbox: z.string(),
  subject: z.string(),
  from: z.string(),
  to: z.string(),
  cc: z.string(),
  date: z.string(),
  body: z.string().describe("Plain-text body."),
  bodyHTML: z.string().describe("HTML body, present only when the message has one.").optional(),
  isRead: z.boolean(),
  senderLogoURL: z.string().describe("The https URL of the sender's BIMI logo, an SVG, present only when the message passed DMARC for its From domain and that domain publishes one.").optional(),
  attachments: z.array(mailAttachmentSchema).describe("The message's files and inline parts, metadata only. Absent when there are none.").optional(),
});

const mailAttachmentReadResultSchema = z.strictObject({
  filename: z.string(),
  contentType: z.string(),
  size: z.int().describe("Bytes of the decoded file."),
  contentBase64: z.string().describe("The file's bytes, base64-encoded."),
});

const mailMessageMarkResultSchema = z.strictObject({
  marked: z.literal(true),
  uid: z.string().min(1).describe("The message that was marked."),
});

const mailMessageMoveResultSchema = z.strictObject({
  moved: z.literal(true),
  uid: z.string().min(1).describe("The message that was moved, as it was known in the mailbox it left."),
});

const mailMessageSendResultSchema = z.strictObject({
  sent: z.literal(true),
  messageID: z.string().min(1).describe("The Message-ID header the sent message carries."),
  appendedTo: z.string().describe("Mailbox the sent copy was saved to.").optional(),
  appendWarning: z.string().describe("Why the sent copy could not be saved. The message itself was still sent.").optional(),
});

export const mailToolDefinitions: CapabilityToolDefinition[] = [
  {
    name: "mail_attachment_download",
    namespace: "mail",
    answeredBy: CapabilityAnsweredBy.Company,
    privacyClass: "workspace_mail",
    policyResource: "tool:mail_attachment_download",
    description: `Download one mail attachment by the partID mail_message_read lists: the answer is an address that opens the file for ${downloadAddressLifetime}. Use it instead of mail_attachment_read, whose answer carries the bytes themselves. ${callAgainUntilReady} Refuses parts over 25 MiB.`,
    version: "1",
    estimatedLatency: CapabilityEstimatedLatency.Medium,
    modelVisibility: CapabilityModelVisibility.Hidden,
    inputSchema: mailAttachmentReadInputSchema,
    result: { schema: downloadableFileResultSchema, effects: [] },
    sideEffect: CapabilitySideEffect.Read,
  },
  {
    name: "mail_attachment_read",
    namespace: "mail",
    answeredBy: CapabilityAnsweredBy.Company,
    privacyClass: "workspace_mail",
    policyResource: "tool:mail_attachment_read",
    description: "Read one mail attachment's file bytes, base64-encoded, by the partID mail_message_read lists. Call it only when the user wants the attachment's content. Refuses parts over 25 MiB.",
    version: "1",
    estimatedLatency: CapabilityEstimatedLatency.Medium,
    inputSchema: mailAttachmentReadInputSchema,
    result: { schema: mailAttachmentReadResultSchema, effects: [] },
    sideEffect: CapabilitySideEffect.Read,
  },
  {
    name: "mail_connection_start",
    namespace: "mail",
    answeredBy: CapabilityAnsweredBy.Company,
    privacyClass: "workspace_mail",
    policyResource: "tool:mail_connection_start",
    description: "Start the mail account connection flow and return setup instructions for the requester. Requires the user to be present (RequiresUserPresence=true). Only call this when mail_connection_status reports mail is not connected.",
    version: "1",
    estimatedLatency: CapabilityEstimatedLatency.Interactive,
    inputSchema: mailConnectionStartInputSchema,
    inputIntentSchema: mailConnectionStartInputIntentSchema,
    result: { schema: mailConnectionStartResultSchema, effects: [] },
    sideEffect: CapabilitySideEffect.Connect,
    approval: { required: true, because: 'Connecting a mailbox gives the agent another account to read and send through.' },
    requiresUserPresence: true,
  },
  {
    name: "mail_connection_status",
    namespace: "mail",
    answeredBy: CapabilityAnsweredBy.Company,
    privacyClass: "workspace_mail",
    policyResource: "tool:mail_connection_status",
    description: "Check the mail connection: whether the requester's email account is connected. Answers this when a mail call has failed for want of an account, or when none has been made yet.",
    version: "2",
    estimatedLatency: CapabilityEstimatedLatency.Low,
    inputSchema: mailConnectionStatusInputSchema,
    result: { schema: mailConnectionStatusResultSchema, effects: [] },
    sideEffect: CapabilitySideEffect.Read,
  },
  {
    name: "mail_connection_update",
    namespace: "mail",
    answeredBy: CapabilityAnsweredBy.Record,
    privacyClass: "workspace_mail",
    policyResource: "tool:mail_connection_update",
    description: "Update the requester's own mail connection: the display name in From, the folder the mail page opens on and new mail is announced from, and the folder sent copies are saved to. Only the fields the call names change. The mail servers, the address and the passwords change only in the app, on the mail page.",
    version: "1",
    estimatedLatency: CapabilityEstimatedLatency.Low,
    modelVisibility: CapabilityModelVisibility.Hidden,
    inputSchema: mailConnectionUpdateInputSchema,
    inputIntentSchema: mailConnectionUpdateInputIntentSchema,
    result: { schema: mailConnectionUpdateResultSchema, effects: [{ objectType: "mail_account", effect: ResourceMutationEffect.Updated, effectIdentity: ResourceEffectIdentity.Singleton }] },
    sideEffect: CapabilitySideEffect.WorkspaceWrite,
  },
  {
    name: "mail_mailbox_list",
    namespace: "mail",
    answeredBy: CapabilityAnsweredBy.Company,
    privacyClass: "workspace_mail",
    policyResource: "tool:mail_mailbox_list",
    description: "List the requester's mail folders with their unread and total counts. Call this to learn the folder names the other mail tools take as `mailbox`, rather than guessing them.",
    version: "1",
    estimatedLatency: CapabilityEstimatedLatency.Medium,
    inputSchema: mailMailboxListInputSchema,
    result: { schema: mailMailboxListResultSchema, effects: [] },
    sideEffect: CapabilitySideEffect.Read,
  },
  {
    name: "mail_message_list",
    namespace: "mail",
    answeredBy: CapabilityAnsweredBy.Company,
    privacyClass: "workspace_mail",
    policyResource: "tool:mail_message_list",
    description: "List the mail in a mailbox folder, one page of messages at a time. Use this to browse recent email; use mail_message_search when you need to find by keyword or subject.",
    version: "1",
    estimatedLatency: CapabilityEstimatedLatency.Medium,
    inputSchema: mailMessageListInputSchema,
    result: { schema: mailMessageListResultSchema, effects: [] },
    sideEffect: CapabilitySideEffect.Read,
  },
  {
    name: "mail_message_mark",
    namespace: "mail",
    answeredBy: CapabilityAnsweredBy.Company,
    privacyClass: "workspace_mail",
    policyResource: "tool:mail_message_mark",
    description: "Set the read (seen) or starred (flagged) status of one mail message. The UID and mailbox must come from a prior list or search result. Omit a flag field to leave it unchanged.",
    version: "1",
    estimatedLatency: CapabilityEstimatedLatency.Medium,
    inputSchema: mailMessageMarkInputSchema,
    inputIntentSchema: mailMessageMarkInputIntentSchema,
    result: { schema: mailMessageMarkResultSchema, effects: [{ objectType: "email", effect: ResourceMutationEffect.Updated, resultField: "uid", effectIdentity: ResourceEffectIdentity.ID }] },
    sideEffect: CapabilitySideEffect.WorkspaceWrite,
  },
  {
    name: "mail_message_move",
    namespace: "mail",
    answeredBy: CapabilityAnsweredBy.Company,
    privacyClass: "workspace_mail",
    policyResource: "tool:mail_message_move",
    description: "Move one mail message to a different mailbox folder (e.g. Archive, Trash). The UID and mailbox must come from a prior list or search result. Use this to archive or sort messages.",
    version: "1",
    estimatedLatency: CapabilityEstimatedLatency.Medium,
    inputSchema: mailMessageMoveInputSchema,
    inputIntentSchema: mailMessageMoveInputIntentSchema,
    result: { schema: mailMessageMoveResultSchema, effects: [{ objectType: "email", effect: ResourceMutationEffect.Updated, resultField: "uid", effectIdentity: ResourceEffectIdentity.ID }] },
    sideEffect: CapabilitySideEffect.WorkspaceWrite,
  },
  {
    name: "mail_message_read",
    namespace: "mail",
    answeredBy: CapabilityAnsweredBy.Company,
    privacyClass: "workspace_mail",
    policyResource: "tool:mail_message_read",
    description: "Fetch the full content of a single mail message by its mailbox name and UID. The UID must come from a prior mail_message_list or mail_message_search result — never invent a UID.",
    version: "1",
    estimatedLatency: CapabilityEstimatedLatency.Medium,
    inputSchema: mailMessageReadInputSchema,
    result: { schema: mailMessageReadResultSchema, effects: [] },
    sideEffect: CapabilitySideEffect.Read,
  },
  {
    name: "mail_message_search",
    namespace: "mail",
    answeredBy: CapabilityAnsweredBy.Company,
    privacyClass: "workspace_mail",
    policyResource: "tool:mail_message_search",
    description: "Search mail messages by keyword, sender, or subject. Returns matching messages with their UIDs for use with mail.message.read. Do not put pagination cursors in the query field.",
    version: "1",
    estimatedLatency: CapabilityEstimatedLatency.Medium,
    inputSchema: mailMessageSearchInputSchema,
    result: { schema: mailMessageListResultSchema, effects: [] },
    sideEffect: CapabilitySideEffect.Read,
  },
  {
    name: "mail_message_send",
    namespace: "mail",
    answeredBy: CapabilityAnsweredBy.Company,
    privacyClass: "workspace_mail",
    policyResource: "tool:mail_message_send",
    description: "Send an email message from the requester's connected mail account. Provide at least one recipient in 'to', a subject, and text, html, or both.",
    version: "2",
    estimatedLatency: CapabilityEstimatedLatency.Medium,
    inputSchema: mailMessageSendInputSchema,
    inputIntentSchema: mailMessageSendInputIntentSchema,
    result: { schema: mailMessageSendResultSchema, effects: [{ objectType: "email", effect: ResourceMutationEffect.Sent, resultField: "messageID", effectIdentity: ResourceEffectIdentity.ID }] },
    sideEffect: CapabilitySideEffect.ExternalSend,
    approvalQuotedField: "text",
    completionEvidence: { mode: "success", action: "send_email", targetKind: "email" },
    idempotency: { supported: true, required: false, scope: "operation" },
  },
];

export type MailConnectionUpdateInput = z.infer<typeof mailConnectionUpdateInputSchema>;
export type MailConnectionUpdateResult = z.infer<typeof mailConnectionUpdateResultSchema>;
