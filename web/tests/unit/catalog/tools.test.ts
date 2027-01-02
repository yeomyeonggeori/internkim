import { describe, expect, test } from 'bun:test';
import { z } from 'zod';

import { commandLinesPerCall } from '../../../src/lib/server/public-api/catalog/command-lines';

import {
  ArtifactKind,
  ArtifactToolName,
  CalendarToolName,
  DocumentToolName,
  ImageToolName,
  MessageAuthor,
  MessageDeliveryStatus,
  MessageSearchScope,
  MessageTargetType,
  MessageToolName,
  ScheduleToolName,
  WebToolName,
  WorkspaceTaskInitialStatus,
  WorkspaceTaskSize,
  artifactReviewInputSchema,
  artifactReviewResultSchema,
  buildCapabilityToolCatalog,
  calendarAddInputSchema,
  capabilityToolResultSchema,
  capabilityToolInputSchema,
  calendarDeleteInputSchema,
  calendarDeleteInputIntentSchema,
  calendarListInputSchema,
  calendarUpdateInputSchema,
  calendarUpdateInputIntentSchema,
  documentReadInputSchema,
  documentReadResultSchema,
  imageReadInputSchema,
  imageReadResultSchema,
  messageContextInputSchema,
  messageContextResultSchema,
  messageDeleteInputSchema,
  messageDeleteResultSchema,
  messageSearchInputSchema,
  messageSearchResultSchema,
  messageSendInputSchema,
  messageSendResultSchema,
  messageUpdateInputSchema,
  messageUpdateResultSchema,
  scheduleCancelInputSchema,
  scheduleCreateInputSchema,
  scheduleUpdateInputIntentSchema,
  scheduleUpdateInputSchema,
  leaveGrantSetInputSchema,
  leaveReturnEarlyInputSchema,
  taskAddInputSchema,
  taskDeleteInputSchema,
  taskDeleteInputIntentSchema,
  taskListInputSchema,
  taskUpdateInputSchema,
  taskUpdateInputIntentSchema,
  webFetchResultSchema,
  webSearchInputSchema,
  webSearchResultSchema,
} from '../../../src/lib/server/public-api/catalog/tools';
import {
  CapabilityAnsweredBy,
  CapabilityModelVisibility,
  CapabilitySideEffect,
  ResourceEffectIdentity,
  protocolVersion,
} from '../../../src/lib/server/public-api/catalog/protocol';

let catalogBuiltOnce: ReturnType<typeof buildCapabilityToolCatalog> | undefined;

function builtCatalog() {
  catalogBuiltOnce ??= buildCapabilityToolCatalog(protocolVersion);
  return catalogBuiltOnce;
}

describe('canonical capability tools', () => {
  test('offers exactly this roster', () => {
    const catalog = builtCatalog();

    expect(catalog.tools.map(tool => tool.name).sort()).toEqual([
      'artifact_review',
      'attendance_add',
      'attendance_changes_page_get',
      'attendance_current_get',
      'attendance_delete',
      'attendance_leave_policy_get',
      'attendance_leave_policy_set',
      'attendance_list',
      'attendance_team_dashboard_get',
      'attendance_team_page_get',
      'attendance_update',
      'attendance_work_policy_get',
      'attendance_work_policy_set',
      'attendance_work_status_get',
      'browser_act',
      'browser_handoff',
      'browser_read',
      'calendar_subscription_add',
      'calendar_subscription_delete',
      'calendar_subscription_get',
      'channel_add',
      'channel_archive',
      'channel_delete',
      'channel_get',
      'channel_join',
      'channel_leave',
      'channel_list',
      'channel_member_add',
      'channel_member_delete',
      'channel_order_get',
      'channel_order_set',
      'channel_owner_add',
      'channel_owner_update',
      'channel_pin',
      'channel_restore',
      'channel_unpin',
      'channel_update',
      'channel_webhook_delete',
      'channel_webhook_list',
      'circle_channel_add',
      'circle_channel_delete',
      'circle_list',
      'circle_member_update',
      'circle_update',
      'company_credits_get',
      'company_document_classify',
      'company_document_download',
      'company_document_list',
      'company_document_recall',
      'company_document_register',
      'company_document_search',
      'company_document_update',
      'company_document_upload',
      'company_equity_add',
      'company_equity_delete',
      'company_equity_list',
      'company_file_storage_get',
      'company_holiday_add',
      'company_holiday_delete',
      'company_holiday_list',
      'company_holiday_update',
      'company_image_upload',
      'company_info_get',
      'company_info_set',
      'company_invoice_list',
      'company_metric_list',
      'company_metric_record',
      'company_model_rule_add',
      'company_model_rule_delete',
      'company_model_rule_list',
      'company_model_rule_update',
      'company_record_add',
      'company_record_delete',
      'company_record_list',
      'company_record_update',
      'company_settings_get',
      'company_settings_update',
      'company_top_up_get',
      'connection_delete',
      'connection_request',
      'conversation_block_add',
      'conversation_block_delete',
      'conversation_block_list',
      'conversation_hide',
      'conversation_list',
      'conversation_mark',
      'conversation_mute',
      'conversation_report_add',
      'conversation_report_list',
      'conversation_report_update',
      'conversation_reveal',
      'conversation_unmute',
      'crm_activity_list',
      'crm_activity_save',
      'crm_contact_add',
      'crm_contact_archive',
      'crm_contact_list',
      'crm_contact_update',
      'crm_opportunity_add',
      'crm_opportunity_archive',
      'crm_opportunity_list',
      'crm_opportunity_move',
      'crm_opportunity_update',
      'crm_organization_add',
      'crm_organization_archive',
      'crm_organization_list',
      'crm_organization_update',
      'crm_record_import',
      'crm_vocabulary_get',
      'crm_vocabulary_set',
      'currency_conversion_get',
      'currency_list',
      'dataroom_category_update',
      'dataroom_company_get',
      'dataroom_field_name_update',
      'dataroom_field_update',
      'dataroom_get',
      'dataroom_link_add',
      'dataroom_link_delete',
      'dataroom_links_get',
      'dataroom_preview_get',
      'dataroom_publication_update',
      'desktop_act',
      'desktop_handoff',
      'desktop_read',
      'desktop_run',
      'document_read',
      'event_add',
      'event_delete',
      'event_list',
      'event_update',
      'file_add',
      'file_download',
      'file_list',
      'file_upload',
      'host_computer_delete',
      'host_computer_list',
      'host_computer_update',
      'host_diagnostics_get',
      'host_handoff_list',
      'host_handoff_update',
      'host_run_approve',
      'host_run_content_decide',
      'host_run_content_request',
      'host_run_delete',
      'host_run_get',
      'host_run_list',
      'host_run_retry',
      'host_run_stop',
      'host_session_stop',
      'host_update',
      'host_version_get',
      'image_generate',
      'image_read',
      'leave_balance',
      'leave_decide',
      'leave_delete',
      'leave_grant_set',
      'leave_list',
      'leave_request',
      'leave_return_early',
      'leave_update',
      'leave_working_days_get',
      'mail_attachment_download',
      'mail_attachment_read',
      'mail_connection_start',
      'mail_connection_status',
      'mail_connection_update',
      'mail_mailbox_list',
      'mail_message_list',
      'mail_message_mark',
      'mail_message_move',
      'mail_message_read',
      'mail_message_search',
      'mail_message_send',
      'memory_fact_delete',
      'memory_fact_list',
      'message_attachment_download',
      'message_context',
      'message_delete',
      'message_emoji_list',
      'message_inbox_list',
      'message_question_answer',
      'message_reaction_add',
      'message_reaction_delete',
      'message_reported_delete',
      'message_search',
      'message_send',
      'message_update',
      'notification_settings_get',
      'notification_settings_set',
      'notification_test_send',
      'person_account_delete',
      'person_administrator_update',
      'person_connected_app_delete',
      'person_connected_app_list',
      'person_consent_add',
      'person_consent_get',
      'person_invite',
      'person_list',
      'person_message_delete',
      'person_password_reset',
      'person_picture_set',
      'person_time_zone_update',
      'person_token_delete',
      'person_token_list',
      'person_update',
      'person_withdraw',
      'persona_identity_get',
      'persona_identity_update',
      'persona_learned_skill_get',
      'persona_learned_skill_update',
      'persona_learning_get',
      'persona_learning_update',
      'persona_principles_get',
      'persona_principles_revert',
      'persona_principles_update',
      'persona_profile_get',
      'persona_profile_update',
      'persona_skill_list',
      'plugin_add',
      'plugin_delete',
      'plugin_directory_list',
      'plugin_list',
      'plugin_server_get',
      'plugin_set',
      'plugin_update',
      'schedule_cancel',
      'schedule_create',
      'schedule_delete',
      'schedule_list',
      'schedule_update',
      'secret_add',
      'secret_delete',
      'secret_list',
      'secret_request',
      'secret_sealing_key_get',
      'speech_settings_get',
      'speech_settings_set',
      'speech_status_get',
      'speech_synthesize',
      'speech_transcribe',
      'task_add',
      'task_board_get',
      'task_delete',
      'task_draft_get',
      'task_get',
      'task_invitation_delete',
      'task_invitation_list',
      'task_invite',
      'task_label_get',
      'task_list',
      'task_period_list',
      'task_relationship_get',
      'task_report_get',
      'task_update',
      'task_vocabulary_set',
      'team_add',
      'team_delete',
      'team_list',
      'team_update',
      'web_fetch',
      'web_search',
    ]);
  });

  test('publishes every tool exactly once, strictly, under this protocol version', () => {
    const catalog = builtCatalog();

    expect(catalog.protocolVersion).toBe(protocolVersion);
    expect(catalog.tools.length).toBeGreaterThan(0);
    expect(new Set(catalog.tools.map(tool => tool.name)).size).toBe(catalog.tools.length);
    expect(catalog.tools.every(tool => tool.inputSchemaStrict && tool.outputSchemaStrict)).toBe(true);
    expect(catalog.tools.every(tool => tool.name === tool.canonicalName && tool.name === tool.modelName)).toBe(true);
  });

  test('quotes beneath an approval question only an input the tool takes', () => {
    const catalog = builtCatalog();
    const quotedInputsTheToolDoesNotTake = catalog.tools
      .filter(tool => tool.approvalQuotedField !== undefined && !inputNames(tool.inputSchema).includes(tool.approvalQuotedField))
      .map(tool => `${tool.name}.${tool.approvalQuotedField}`);

    expect(catalog.tools.some(tool => tool.approvalQuotedField !== undefined)).toBe(true);
    expect(quotedInputsTheToolDoesNotTake).toEqual([]);
  });

  // A tool the model can call promises a shape back, so it carries a contract. A
  // tool carrying none answers in the invoke envelope and is never shown to the
  // model, because there would be nothing to tell it about the answer.
  test('never shows the model a tool whose answer has no shape', () => {
    const catalog = builtCatalog();

    for (const tool of catalog.tools) {
      if (tool.resultContract === undefined) {
        expect(tool.modelVisible).toBe(false);
        continue;
      }
      expect(JSON.stringify(tool.outputSchema)).toBe(JSON.stringify(tool.resultContract.schema));
    }
    expect(catalog.tools.every(tool => !tool.modelVisible || tool.resultContract !== undefined)).toBe(true);
  });

  test('names the answerer of every tool', () => {
    const catalog = builtCatalog();
    const answerers = Object.values(CapabilityAnsweredBy);

    expect(catalog.tools.every(tool => answerers.includes(tool.answeredBy))).toBe(true);
    expect(catalog.tools.filter(tool => tool.answeredBy === CapabilityAnsweredBy.Record).length).toBeGreaterThan(0);
    expect(catalog.tools.filter(tool => tool.answeredBy === CapabilityAnsweredBy.Company).length).toBeGreaterThan(0);
    expect(catalog.tools.filter(tool => tool.answeredBy === CapabilityAnsweredBy.Local).length).toBeGreaterThan(0);
  });

  test('runs every browser tool in the company browser', () => {
    const catalog = builtCatalog();
    const browserTools = catalog.tools.filter(tool => tool.namespace === 'browser');

    expect(browserTools.length).toBeGreaterThan(0);
    for (const tool of browserTools) {
      expect(tool.answeredBy).toBe(CapabilityAnsweredBy.Local);
      expect(tool.privacyClass).toBe('device_browser');
      expect(tool.requiresUserPresence).toBe(false);
    }
  });

  test("runs every desktop tool on the requester's own computer, and only while they are there", () => {
    const catalog = builtCatalog();
    const desktopTools = catalog.tools.filter(tool => tool.namespace === 'desktop');

    expect(desktopTools.map(tool => tool.name).sort()).toEqual(['desktop_act', 'desktop_handoff', 'desktop_read', 'desktop_run']);
    for (const tool of desktopTools) {
      expect(tool.answeredBy).toBe(CapabilityAnsweredBy.Local);
      expect(tool.privacyClass).toBe('requester_desktop');
      expect(tool.requiresUserPresence).toBe(true);
    }
  });

  test('keeps the tools that carry a sealed secret or its key away from the model', () => {
    const catalog = builtCatalog();
    const secretTools = catalog.tools.filter(tool => tool.namespace === 'secret');
    const hidden = secretTools.filter(tool => tool.modelVisibility === CapabilityModelVisibility.Hidden).map(tool => tool.name).sort();
    const request = secretTools.find(tool => tool.name === 'secret_request');

    expect(hidden).toEqual(['secret_add', 'secret_sealing_key_get']);
    expect(request?.answeredBy).toBe(CapabilityAnsweredBy.Local);
    expect(request?.requiresUserPresence).toBe(true);
    expect(secretTools.every(tool => tool.privacyClass === 'requester_secret')).toBe(true);
  });

  test('publishes explicit intent schemas for model-visible state changes', () => {
    const catalog = builtCatalog();
    const stateChangingTools = catalog.tools.filter(tool =>
      tool.modelVisibility === CapabilityModelVisibility.Visible
      && tool.sideEffectClass !== CapabilitySideEffect.Read
      && tool.sideEffectClass !== CapabilitySideEffect.Computation
    );

    expect(stateChangingTools.map(tool => tool.name)).toEqual([
      ScheduleToolName.Create,
      ScheduleToolName.Update,
      ScheduleToolName.Cancel,
      'task_add',
      'task_update',
      'task_delete',
      'task_vocabulary_set',
      'person_update',
      'person_administrator_update',
      'person_invite',
      'person_withdraw',
      'person_password_reset',
      'person_message_delete',
      'team_add',
      'team_update',
      'team_delete',
      CalendarToolName.Add,
      CalendarToolName.Update,
      CalendarToolName.Delete,
      'calendar_subscription_add',
      'calendar_subscription_delete',
      'leave_request',
      'leave_update',
      'leave_delete',
      'leave_decide',
      'leave_grant_set',
      'leave_return_early',
      'attendance_add',
      'attendance_update',
      'attendance_delete',
      MessageToolName.Send,
      MessageToolName.Update,
      MessageToolName.Delete,
      MessageToolName.ReactionAdd,
      MessageToolName.ReactionDelete,
      MessageToolName.ConversationHide,
      MessageToolName.ConversationReveal,
      'channel_add',
      'channel_join',
      'channel_leave',
      'channel_update',
      'channel_delete',
      'channel_archive',
      'channel_restore',
      'channel_member_add',
      'channel_member_delete',
      'channel_owner_add',
      'channel_owner_update',
      'channel_webhook_delete',
      'image_generate',
      'browser_act',
      'desktop_act',
      'desktop_run',
      'company_document_register',
      'company_document_update',
      'company_document_upload',
      'company_image_upload',
      'company_info_set',
      'company_metric_record',
      'company_record_add',
      'company_record_delete',
      'company_record_update',
      'company_equity_add',
      'company_equity_delete',
      'dataroom_link_add',
      'dataroom_link_delete',
      'dataroom_category_update',
      'dataroom_field_update',
      'dataroom_field_name_update',
      'dataroom_publication_update',
      'task_invite',
      'task_invitation_delete',
      'circle_update',
      'circle_member_update',
      'circle_channel_add',
      'circle_channel_delete',
      'crm_organization_add',
      'crm_organization_update',
      'crm_organization_archive',
      'crm_contact_add',
      'crm_contact_update',
      'crm_contact_archive',
      'crm_opportunity_add',
      'crm_opportunity_update',
      'crm_opportunity_move',
      'crm_opportunity_archive',
      'crm_activity_save',
      'crm_vocabulary_set',
      'crm_record_import',
      'company_settings_update',
      'company_holiday_add',
      'company_holiday_update',
      'company_holiday_delete',
      'attendance_work_policy_set',
      'attendance_leave_policy_set',
      'company_model_rule_add',
      'company_model_rule_update',
      'company_model_rule_delete',
      'secret_request',
      'secret_delete',
      'plugin_add',
      'plugin_update',
      'plugin_delete',
      'connection_request',
      'connection_delete',
      'notification_settings_set',
      'conversation_mute',
      'conversation_unmute',
      'mail_connection_start',
      'mail_message_mark',
      'mail_message_move',
      'mail_message_send',
      'host_update',
      'persona_identity_update',
      'persona_profile_update',
      'persona_principles_update',
      'persona_principles_revert',
      'persona_learning_update',
      'persona_learned_skill_update',
    ]);

    for (const tool of stateChangingTools) {
      if (tool.inputIntentSchema === undefined) {
        throw new Error(`${tool.name} is missing inputIntentSchema`);
      }
      const intentSchema = z.fromJSONSchema(tool.inputIntentSchema);
      expect(intentSchema.safeParse({}).success).toBe(true);
      expect(intentSchema.safeParse({ unexpected: true }).success).toBe(false);
    }

    expect(taskUpdateInputIntentSchema.safeParse({ status: 'completed' }).success).toBe(true);
    expect(taskUpdateInputIntentSchema.safeParse({ status: 'completed', unexpected: true }).success).toBe(false);
  });

  test('defines exact web search inputs and normalized results', () => {
    expect(webSearchInputSchema.safeParse({ query: 'internkim', limit: 3 }).success).toBe(true);
    expect(webSearchInputSchema.safeParse({ query: 'internkim', allowedDomains: ['internkim.example'] }).success).toBe(true);
    expect(webSearchInputSchema.safeParse({ query: 'internkim', limit: 0 }).success).toBe(false);
    expect(webSearchInputSchema.safeParse({ query: '   ' }).success).toBe(false);
    expect(webSearchInputSchema.safeParse({ query: 'internkim', unknown: true }).success).toBe(false);
    expect(webSearchInputSchema.safeParse({}).success).toBe(false);

    const result = {
      provider: 'openrouter',
      remoteLLMInvolved: true,
      compatibility: 'openrouter_server_tool_auto',
      query: 'internkim',
      answer: 'result',
      results: [{
        title: 'InternKim',
        url: 'https://internkim.example',
        snippet: 'An agent platform',
        source: 'internkim.example',
      }],
    };
    expect(webSearchResultSchema.safeParse(result).success).toBe(true);
    expect(webSearchResultSchema.safeParse({ ...result, extra: true }).success).toBe(false);
    expect(webSearchResultSchema.safeParse({ ...result, results: [{ title: 'InternKim' }] }).success).toBe(false);

    const catalog = builtCatalog();
    const descriptor = catalog.tools.find(tool => tool.name === WebToolName.Search);
    expect(descriptor?.resultContract?.effects).toEqual([]);
    expect(descriptor?.requiresApproval).toBeUndefined();
    expect(descriptor?.sideEffectClass).toBe(CapabilitySideEffect.Read);
  });

  test('defines the normalized web fetch result', () => {
    const result = {
      provider: 'openrouter',
      remoteLLMInvolved: true,
      compatibility: 'openrouter_server_tool_auto',
      results: [{ url: 'https://example.com', finalURL: 'https://example.com', title: 'Example', content: 'Page text' }],
      errors: [{ url: 'https://blocked.example', error: 'blocked' }],
    };
    expect(webFetchResultSchema.safeParse(result).success).toBe(true);
    expect(webFetchResultSchema.safeParse({ ...result, errors: undefined }).success).toBe(false);
    expect(webFetchResultSchema.safeParse({ ...result, results: [{ url: 'https://example.com', title: 'Example' }] }).success).toBe(false);

    const catalog = builtCatalog();
    const descriptor = catalog.tools.find(tool => tool.name === WebToolName.Fetch);
    expect(descriptor?.modelVisible).toBe(true);
    expect(descriptor?.resultContract?.effects).toEqual([]);
    expect(descriptor?.sideEffectClass).toBe(CapabilitySideEffect.Read);
  });

  test('shows the model the mail tools the mail skill calls, with the answers admind gives', () => {
    const catalog = builtCatalog();
    const visibleMailToolNames = catalog.tools
      .filter(tool => tool.namespace === 'mail' && tool.modelVisible)
      .map(tool => tool.name);
    expect(visibleMailToolNames).toEqual([
      'mail_attachment_read',
      'mail_connection_start',
      'mail_connection_status',
      'mail_mailbox_list',
      'mail_message_list',
      'mail_message_mark',
      'mail_message_move',
      'mail_message_read',
      'mail_message_search',
      'mail_message_send',
    ]);

    const message = { uid: 42, mailbox: 'INBOX', subject: 'Invoice', from: 'alice@example.com', date: '2026-09-17T09:00:00Z', preview: 'Attached', isRead: false };
    expect(capabilityToolResultSchema('mail_message_list')?.safeParse({ messages: [message], nextCursor: '' }).success).toBe(true);
    expect(capabilityToolResultSchema('mail_message_search')?.safeParse({ messages: null, nextCursor: '' }).success).toBe(false);
    expect(capabilityToolResultSchema('mail_message_read')?.safeParse({
      uid: 42, mailbox: 'INBOX', subject: 'Invoice', from: 'alice@example.com', to: 'me@example.com', cc: '', date: '2026-09-17T09:00:00Z', body: 'Hello', isRead: true,
    }).success).toBe(true);
    expect(capabilityToolResultSchema('mail_message_read')?.safeParse({
      uid: 42, mailbox: 'INBOX', subject: 'Invoice', from: 'alice@example.com', to: 'me@example.com', cc: '', date: '2026-09-17T09:00:00Z', body: 'Hello', isRead: true,
      senderLogoURL: 'https://example.com/logo.svg',
    }).success).toBe(true);
    expect(capabilityToolResultSchema('mail_message_read')?.safeParse({
      uid: 42, mailbox: 'INBOX', subject: 'Invoice', from: 'alice@example.com', to: 'me@example.com', cc: '', date: '2026-09-17T09:00:00Z', body: 'Hello', isRead: true,
      attachments: [{ partID: '2', filename: 'invoice.pdf', contentType: 'application/pdf', size: 1200, contentID: '', isInline: false }],
    }).success).toBe(true);
    expect(capabilityToolResultSchema('mail_message_read')?.safeParse({
      uid: 42, mailbox: 'INBOX', subject: 'Invoice', from: 'alice@example.com', to: 'me@example.com', cc: '', date: '2026-09-17T09:00:00Z', body: 'Hello', isRead: true,
      attachments: [{ partID: '2', filename: 'invoice.pdf', contentType: 'application/pdf', size: 1200, contentID: '', isInline: false, contentBase64: 'JVBERi0xLjQK' }],
    }).success).toBe(false);
    expect(capabilityToolResultSchema('mail_message_list')?.safeParse({ messages: [{ ...message, hasAttachments: true }], nextCursor: '' }).success).toBe(true);
    expect(capabilityToolResultSchema('mail_attachment_read')?.safeParse({ filename: 'invoice.pdf', contentType: 'application/pdf', size: 9, contentBase64: 'JVBERi0xLjQK' }).success).toBe(true);
    expect(capabilityToolResultSchema('mail_attachment_read')?.safeParse({ filename: 'invoice.pdf', contentType: 'application/pdf', size: 9 }).success).toBe(false);
    expect(capabilityToolResultSchema('mail_message_send')?.safeParse({ sent: true, messageID: 'sent-1@example.com', appendedTo: 'Sent' }).success).toBe(true);
    expect(capabilityToolResultSchema('mail_message_send')?.safeParse({ sent: true, appendedTo: 'Sent' }).success).toBe(false);
    expect(capabilityToolResultSchema('mail_message_send')?.safeParse({ sent: false, messageID: 'sent-1@example.com' }).success).toBe(false);
    expect(capabilityToolResultSchema('mail_connection_start')?.safeParse({
      status: 'configuration_required', provider: 'manual', setupURL: 'http://admind.local/mail/',
    }).success).toBe(true);

    const sendTool = catalog.tools.find(tool => tool.name === 'mail_message_send');
    expect(sendTool?.resultContract?.effects).toEqual([
      { objectType: 'email', effect: 'sent', resultField: 'messageID', effectIdentity: ResourceEffectIdentity.ID },
    ]);
    expect(sendTool?.completionEvidence).toEqual({ mode: 'success', action: 'send_email', targetKind: 'email' });
    expect(capabilityToolResultSchema('mail_message_mark')?.safeParse({ marked: true, uid: '42' }).success).toBe(true);
    expect(capabilityToolResultSchema('mail_message_mark')?.safeParse({ marked: true }).success).toBe(false);
    expect(capabilityToolResultSchema('mail_message_move')?.safeParse({ moved: true, uid: '42' }).success).toBe(true);
    expect(capabilityToolResultSchema('mail_message_move')?.safeParse({ moved: true, uid: 42 }).success).toBe(false);
  });

  test('sends mail as text, html or both, with files named by their workspace paths', () => {
    const sendInput = capabilityToolInputSchema('mail_message_send');
    const addressed = { to: ['recipient@example.com'], subject: 'Report' };
    expect(sendInput?.safeParse({ ...addressed, text: 'Hello' }).success).toBe(true);
    expect(sendInput?.safeParse({ ...addressed, html: '<p>Hello</p>', replyTo: ['replies@example.com'], fromName: '이샘플' }).success).toBe(true);
    expect(sendInput?.safeParse({ ...addressed, text: 'See the file', attachments: ['/workspace/private/people/p1/report.pdf'], headers: ['In-Reply-To: <earlier@example.com>'] }).success).toBe(true);
    expect(sendInput?.safeParse({ ...addressed, body: 'Hello' }).success).toBe(false);
    expect(sendInput?.safeParse({ ...addressed, text: 'Hello', attachments: [{ filename: 'report.pdf', content: 'JVBERi0xLjQK' }] }).success).toBe(false);
    expect(builtCatalog().tools.find(tool => tool.name === 'mail_message_send')?.approvalQuotedField).toBe('text');
  });

  test('holds the browser tools to command lines and what each one printed', () => {
    const catalog = builtCatalog();
    for (const name of ['browser_read', 'browser_act']) {
      const tool = catalog.tools.find(candidate => candidate.name === name);
      expect(tool?.inputSchema).toMatchObject({
        required: ['commands'],
        properties: { commands: { maxItems: commandLinesPerCall, items: { type: 'array', items: { type: 'string' } } } },
      });
      expect(Object.keys(tool?.inputSchema.properties ?? {}).sort()).toEqual(name === 'browser_act' ? ['attachments', 'commands'] : ['commands']);
    }
    const picture = { filename: 'shot.png', contentType: 'image/png', sizeBytes: 3, contentBase64: 'AAAA' };

    expect(capabilityToolResultSchema('browser_act')?.safeParse({ output: '{"success":true,"data":{}}' }).success).toBe(true);
    expect(capabilityToolResultSchema('browser_read')?.safeParse({ output: '{"success":true}', attachments: [picture] }).success).toBe(true);
    expect(capabilityToolResultSchema('browser_read')?.safeParse({ output: '', attachments: [{ ...picture, devicePath: 'shot.png' }] }).success).toBe(false);
    expect(capabilityToolResultSchema('browser_act')?.safeParse({ ok: true, action: 'click', target: '@e1', capturedAt: '2026-07-19T00:00:00Z' }).success).toBe(false);
  });

  test('defines exact artifact review evidence and result contracts', () => {
    const reviewInput = {
      artifactKind: ArtifactKind.Slides,
      intent: 'Check the customer support landing page',
      rubric: 'Verify hierarchy, text fit, and primary interaction',
      evidence: [{
        role: 'desktopScreenshot',
        path: '/tmp/internkim-attachment-files/slide.png',
        mimeType: 'image/png',
        label: 'Desktop preview',
      }],
    };
    const reviewResult = {
      passed: false,
      issues: [{
        severity: 'warning',
        category: 'visualHierarchy',
        target: 'Primary action',
        message: 'The action is hard to distinguish.',
        suggestedFix: 'Increase contrast.',
      }],
      acceptedWarnings: [],
      summary: 'One visual hierarchy issue remains.',
    };

    expect(artifactReviewInputSchema.safeParse(reviewInput).success).toBe(true);
    expect(artifactReviewResultSchema.safeParse(reviewResult).success).toBe(true);
    expect(artifactReviewInputSchema.safeParse({ ...reviewInput, evidence: [] }).success).toBe(false);
    expect(artifactReviewInputSchema.safeParse({
      ...reviewInput,
      evidence: [{ ...reviewInput.evidence[0], mimeType: 'text/html' }],
    }).success).toBe(false);
    expect(artifactReviewResultSchema.safeParse({
      ...reviewResult,
      issues: [{ ...reviewResult.issues[0], category: 'performance' }],
    }).success).toBe(false);

    const catalog = builtCatalog();
    for (const toolName of [
      'browser_read',
      'browser_act',
      ArtifactToolName.Review,
    ]) {
      expect(catalog.tools.find(tool => tool.name === toolName)?.resultContract?.effects).toEqual([]);
    }
    expect(catalog.tools.find(tool => tool.name === ArtifactToolName.Review)?.resultContract?.evidenceCondition).toEqual({
      resultField: 'passed',
      equals: true,
    });
  });

  test('keeps task mutation contracts exact', () => {
    const catalog = builtCatalog();
    const addTool = catalog.tools.find(tool => tool.name === 'task_add');
    const updateTool = catalog.tools.find(tool => tool.name === 'task_update');
    const deleteTool = catalog.tools.find(tool => tool.name === 'task_delete');

    expect(addTool?.resultContract?.effects).toEqual([
      { objectType: 'task', effect: 'created', resultField: 'taskID', effectIdentity: ResourceEffectIdentity.ID },
    ]);
    expect(updateTool?.resultContract?.effects).toEqual([
      { objectType: 'task', effect: 'updated', resultField: 'taskID', effectIdentity: ResourceEffectIdentity.ID },
    ]);
    expect(deleteTool?.resultContract?.effects).toEqual([
      { objectType: 'task', effect: 'deleted', resultField: 'taskID', effectIdentity: ResourceEffectIdentity.ID },
    ]);
    expect(deleteTool?.requiresApproval).toBe(true);
  });

  test('asks the requester before it changes who administers the company, and nowhere else changes it', () => {
    const tools = builtCatalog().tools;
    const changesAdministrators = tools.filter(tool =>
      tool.sideEffectClass !== CapabilitySideEffect.Read && Object.hasOwn(tool.inputSchema.properties ?? {}, 'isAdmin'));

    expect(changesAdministrators.map(tool => [tool.name, tool.sideEffectClass, tool.requiresApproval])).toEqual([
      ['person_administrator_update', CapabilitySideEffect.Destructive, true],
    ]);
  });

  test('keeps runtime task identities out of user intent', () => {
    expect(taskUpdateInputIntentSchema.safeParse({ title: 'quarterly settlement review' }).success).toBe(true);
    expect(taskUpdateInputIntentSchema.safeParse({ taskHint: 'task-1' }).success).toBe(false);
    expect(taskDeleteInputIntentSchema.safeParse({}).success).toBe(true);
    expect(taskDeleteInputIntentSchema.safeParse({ taskHint: 'task-1' }).success).toBe(false);
  });

  test('keeps calendar metadata and mutation contracts explicit', () => {
    const catalog = builtCatalog();
    const addTool = catalog.tools.find(tool => tool.name === CalendarToolName.Add);
    const listTool = catalog.tools.find(tool => tool.name === CalendarToolName.List);
    const updateTool = catalog.tools.find(tool => tool.name === CalendarToolName.Update);
    const deleteTool = catalog.tools.find(tool => tool.name === CalendarToolName.Delete);

    expect(addTool).toMatchObject({
      namespace: 'calendar',
      privacyClass: 'workspace_calendar',
      policyResource: 'tool:event_add',
    });
    expect(addTool?.resultContract?.effects).toEqual([
      { objectType: 'calendar', effect: 'created', resultField: 'eventID', effectIdentity: ResourceEffectIdentity.ID },
    ]);
    expect(listTool?.resultContract?.effects).toEqual([]);
    expect(updateTool?.resultContract?.effects).toEqual([
      { objectType: 'calendar', effect: 'updated', resultField: 'eventID', effectIdentity: ResourceEffectIdentity.ID },
    ]);
    expect(deleteTool?.resultContract?.effects).toEqual([
      { objectType: 'calendar', effect: 'deleted', resultField: 'eventID', effectIdentity: ResourceEffectIdentity.ID },
    ]);
    expect(deleteTool?.requiresApproval).toBe(true);
  });

  test('keeps runtime calendar identities out of user intent', () => {
    expect(calendarUpdateInputIntentSchema.safeParse({ startsAt: '2026-07-24T15:00:00+09:00' }).success).toBe(true);
    expect(calendarUpdateInputIntentSchema.safeParse({ eventHint: 'event-1' }).success).toBe(false);
    expect(calendarDeleteInputIntentSchema.safeParse({}).success).toBe(true);
    expect(calendarDeleteInputIntentSchema.safeParse({ eventHint: 'event-1' }).success).toBe(false);
  });

  test('keeps schedule write contracts explicit', () => {
    const catalog = builtCatalog();
    const createTool = catalog.tools.find(tool => tool.name === ScheduleToolName.Create);
    const updateTool = catalog.tools.find(tool => tool.name === ScheduleToolName.Update);
    const cancelTool = catalog.tools.find(tool => tool.name === ScheduleToolName.Cancel);

    expect(createTool?.resultContract?.effects).toEqual([
      { objectType: 'schedule', effect: 'created', resultField: 'scheduleID', effectIdentity: ResourceEffectIdentity.ID },
    ]);
    expect(updateTool?.resultContract?.effects).toEqual([
      { objectType: 'schedule', effect: 'updated', resultField: 'scheduleID', effectIdentity: ResourceEffectIdentity.ID },
    ]);
    expect(cancelTool?.resultContract?.effects).toEqual([
      { objectType: 'schedule', effect: 'deleted', resultField: 'scheduleIDs', effectIdentity: ResourceEffectIdentity.ID },
    ]);
    expect(createTool?.requiresApproval).toBe(true);
    expect(updateTool?.requiresApproval).toBe(true);
    expect(cancelTool?.requiresApproval).toBeUndefined();
    expect(createTool?.sideEffectClass).toBe(CapabilitySideEffect.WorkspaceWrite);
    expect(updateTool?.sideEffectClass).toBe(CapabilitySideEffect.WorkspaceWrite);
    expect(cancelTool?.sideEffectClass).toBe(CapabilitySideEffect.WorkspaceWrite);
  });

  test('takes an instruction, a cadence, and at least one change', () => {
    expect(scheduleCreateInputSchema.safeParse({
      taskInstruction: '주간 보고서를 정리해 올린다',
      kind: 'cron',
      cronExpression: '0 9 * * 1',
      repeatPolicy: 'unbounded',
    }).success).toBe(true);
    expect(scheduleCreateInputSchema.safeParse({ kind: 'once', runAt: '2026-09-21T09:00:00+09:00' }).success).toBe(false);
    expect(scheduleCreateInputSchema.safeParse({
      taskInstruction: '주간 보고서를 정리해 올린다',
      kind: 'once',
      conversationID: 'channel-1',
    }).success).toBe(false);
    expect(scheduleUpdateInputSchema.safeParse({ scheduleHint: '주간 보고', intervalSecond: 3600 }).success).toBe(true);
    expect(scheduleUpdateInputSchema.safeParse({ scheduleHint: '주간 보고' }).success).toBe(false);
    expect(scheduleCancelInputSchema.safeParse({ scheduleHints: ['주간 보고'] }).success).toBe(true);
    expect(scheduleCancelInputSchema.safeParse({ scheduleHints: [] }).success).toBe(false);
  });

  test('keeps the schedule a write acts on out of user intent', () => {
    expect(scheduleUpdateInputIntentSchema.safeParse({ intervalSecond: 3600 }).success).toBe(true);
    expect(scheduleUpdateInputIntentSchema.safeParse({ scheduleHint: 'schedule-1' }).success).toBe(false);
  });

  test('validates shallow message inputs', () => {
    expect(messageContextInputSchema.safeParse({}).success).toBe(true);
    expect(messageSearchInputSchema.safeParse({
      scope: MessageSearchScope.CurrentChannel,
      authoredBy: MessageAuthor.Assistant,
      queries: ['quarterly settlement'],
      limit: 20,
    }).success).toBe(true);
    expect(messageSendInputSchema.safeParse({
      targetType: MessageTargetType.DirectMessage,
      message: 'please review the quarterly settlement material.',
      personHint: '@support-lead',
    }).success).toBe(true);
    expect(messageUpdateInputSchema.safeParse({
      messageID: 'message-1',
      oldText: 'quarterly settlement material',
      newText: 'quarterly settlement notice',
    }).success).toBe(true);
    expect(messageDeleteInputSchema.safeParse({
      messageIDs: ['message-1', 'message-2'],
    }).success).toBe(true);

    expect(messageContextInputSchema.safeParse({ scope: 'currentChannel' }).success).toBe(false);
    expect(messageSearchInputSchema.safeParse({ query: 'quarterly settlement' }).success).toBe(false);
    expect(messageSearchInputSchema.safeParse({ limit: 26 }).success).toBe(false);
    expect(messageSendInputSchema.safeParse({
      targetType: MessageTargetType.CurrentChannel,
      message: '   ',
    }).success).toBe(false);
    expect(messageSendInputSchema.safeParse({
      targetType: MessageTargetType.DirectMessage,
      message: '',
      personHint: '@support-lead',
      attachments: ['/workspace/photo.png'],
    }).success).toBe(true);
    expect(messageSendInputSchema.safeParse({
      targetType: MessageTargetType.CurrentChannel,
      message: 'notice',
      deliveryTarget: { type: 'currentChannel' },
    }).success).toBe(false);
    expect(messageUpdateInputSchema.safeParse({ messageID: 'message-1' }).success).toBe(false);
    expect(messageDeleteInputSchema.safeParse({ messageIDs: [] }).success).toBe(false);
    expect(messageDeleteInputSchema.safeParse({ messageIDs: ['message-1', 'message-1'] }).success).toBe(false);
  });

  test('requires canonical message result identities', () => {
    const contextResult = {
      platform: 'mattermost',
      conversationID: 'conversation-1',
      conversationType: 'direct',
      channelID: 'channel-1',
      channelName: 'support',
      replyTargetID: 'message-1',
      rootMessageID: '',
      currentMessageID: 'message-1',
      requesterPersonID: 'person-1',
      requesterPlatformUserID: 'user-1',
      botUserID: 'bot-1',
      botUsername: 'internkim',
    };
    const searchResult = {
      scope: MessageSearchScope.CurrentChannel,
      queries: ['quarterly settlement'],
      authoredBy: MessageAuthor.Assistant,
      messageIDs: ['message-1'],
      candidates: [{
        messageID: 'message-1',
        channelID: 'channel-1',
        userID: 'bot-1',
        authoredBy: MessageAuthor.Assistant,
        createdAt: 1784422800000,
        preview: 'quarterly settlement notice',
        deletable: true,
      }],
      hasMore: false,
    };
    const sendResult = {
      messageIDs: ['message-2'],
      deliveryStatus: MessageDeliveryStatus.Sent,
    };
    const updateResult = {
      messageID: 'message-2',
      deliveryStatus: MessageDeliveryStatus.Updated,
      messageUpdated: true,
    };
    const deleteResult = {
      messageIDs: ['message-2'],
      deliveryStatus: MessageDeliveryStatus.Deleted,
    };

    expect(messageContextResultSchema.safeParse(contextResult).success).toBe(true);
    expect(messageSearchResultSchema.safeParse(searchResult).success).toBe(true);
    expect(messageSendResultSchema.safeParse(sendResult).success).toBe(true);
    expect(messageUpdateResultSchema.safeParse(updateResult).success).toBe(true);
    expect(messageDeleteResultSchema.safeParse(deleteResult).success).toBe(true);

    expect(messageContextResultSchema.safeParse({ ...contextResult, extra: true }).success).toBe(false);
    expect(messageSearchResultSchema.safeParse({ ...searchResult, candidates: [{ messageID: 'message-1' }] }).success).toBe(false);
    expect(messageSendResultSchema.safeParse({ ...sendResult, messageIDs: [] }).success).toBe(false);
    expect(messageUpdateResultSchema.safeParse({ ...updateResult, messageID: '' }).success).toBe(false);
    expect(messageDeleteResultSchema.safeParse({ ...deleteResult, messageIDs: ['message-2', 'message-2'] }).success).toBe(false);
  });

  test('publishes exact message effects and approvals', () => {
    const catalog = builtCatalog();
    const contextTool = catalog.tools.find(tool => tool.name === MessageToolName.Context);
    const searchTool = catalog.tools.find(tool => tool.name === MessageToolName.Search);
    const sendTool = catalog.tools.find(tool => tool.name === MessageToolName.Send);
    const updateTool = catalog.tools.find(tool => tool.name === MessageToolName.Update);
    const deleteTool = catalog.tools.find(tool => tool.name === MessageToolName.Delete);

    expect(contextTool?.resultContract?.effects).toEqual([]);
    expect(searchTool?.resultContract?.effects).toEqual([]);
    expect(sendTool?.resultContract?.effects).toEqual([
      { objectType: 'message', effect: 'sent', resultField: 'messageIDs', effectIdentity: ResourceEffectIdentity.ID },
    ]);
    expect(updateTool?.resultContract?.effects).toEqual([
      { objectType: 'message', effect: 'updated', resultField: 'messageID', effectIdentity: ResourceEffectIdentity.ID },
    ]);
    expect(deleteTool?.resultContract?.effects).toEqual([
      { objectType: 'message', effect: 'deleted', resultField: 'messageIDs', effectIdentity: ResourceEffectIdentity.ID },
    ]);
    expect(contextTool?.requiresApproval).toBeUndefined();
    expect(searchTool?.requiresApproval).toBeUndefined();
    expect(sendTool?.requiresApproval).toBe(true);
    expect(updateTool?.requiresApproval).toBeUndefined();
    expect(deleteTool?.requiresApproval).toBe(true);
    expect(sendTool?.idempotency).toEqual({ supported: true, required: false, scope: 'operation' });
    expect(updateTool?.idempotency).toEqual({ supported: false, required: false, scope: 'operation' });
    expect(sendTool?.completionEvidence).toEqual({
      mode: 'success',
      action: 'send_message',
      targetKind: 'message',
    });
  });

  test('validates task inputs without operation aliases', () => {
    expect(taskAddInputSchema.parse({
      title: 'customer support quarterly settlement gap check',
      size: WorkspaceTaskSize.Small,
      status: WorkspaceTaskInitialStatus.planned,
      endsAt: '2026-07-24',
    })).toEqual({
      title: 'customer support quarterly settlement gap check',
      size: WorkspaceTaskSize.Small,
      status: WorkspaceTaskInitialStatus.planned,
      endsAt: '2026-07-24',
    });
    expect(taskListInputSchema.safeParse({ query: 'settlement', scope: 'self' }).success).toBe(true);
    expect(taskUpdateInputSchema.safeParse({ taskHint: 'task-1', title: 'updated title' }).success).toBe(true);
    expect(taskDeleteInputSchema.safeParse({ taskHint: 'task-1' }).success).toBe(true);

    expect(taskAddInputSchema.safeParse({ content: 'invalid alias' }).success).toBe(false);
    expect(taskUpdateInputSchema.safeParse({ taskHint: 'task-1' }).success).toBe(false);
    expect(taskUpdateInputSchema.safeParse({ query: 'settlement', content: 'update' }).success).toBe(false);
    expect(taskDeleteInputSchema.safeParse({ taskHint: 'task-1', query: 'settlement' }).success).toBe(false);
  });

  test('describes a CRM activity\'s kind as the company task type it writes', () => {
    const catalog = builtCatalog();
    const describedProperties = z.looseObject({ properties: z.record(z.string(), z.looseObject({ description: z.string().optional() })) });
    const descriptionOf = (toolName: string, field: string): string => {
      const inputSchema = catalog.tools.find(candidate => candidate.name === toolName)?.inputSchema;
      return describedProperties.parse(inputSchema).properties[field]?.description ?? '';
    };
    const taskTypeRule = descriptionOf('task_update', 'type').split(' Omit to preserve')[0];

    expect(taskTypeRule).toContain('registeredLabels.types');
    expect(descriptionOf('crm_activity_save', 'kind')).toContain(taskTypeRule);
  });

  test('validates calendar inputs with exact mutation identities', () => {
    expect(calendarAddInputSchema.safeParse({
      title: 'customer support weekly check',
      startsAt: '2026-07-24T14:00:00+09:00',
      endsAt: '2026-07-24T15:00:00+09:00',
      participantPersonHints: ['support@example.com'],
    }).success).toBe(true);
    expect(calendarUpdateInputSchema.safeParse({
      eventHint: 'event-1',
      startsAt: '2026-07-24T15:00:00+09:00',
    }).success).toBe(true);
    expect(calendarDeleteInputSchema.safeParse({ eventHint: 'event-1' }).success).toBe(true);
    expect(calendarListInputSchema.safeParse({ limit: 2 }).success).toBe(true);

    expect(calendarUpdateInputSchema.safeParse({ eventHint: 'event-1', notifyMinutesBefore: 0 }).success).toBe(true);

    expect(calendarUpdateInputSchema.safeParse({ eventHint: 'event-1' }).success).toBe(false);
    expect(calendarAddInputSchema.safeParse({
      title: 'customer support weekly check',
      startsAt: '2026-07-24T14:00:00+09:00',
      endsAt: '2026-07-24T15:00:00+09:00',
      notifyMinutesBefore: -30,
    }).success).toBe(false);
    expect(calendarUpdateInputSchema.safeParse({ query: 'weekly check', title: 'change' }).success).toBe(false);
    expect(calendarDeleteInputSchema.safeParse({ query: 'weekly check' }).success).toBe(false);
    expect(calendarListInputSchema.safeParse({ limit: 0 }).success).toBe(false);
    expect(calendarListInputSchema.safeParse({ limit: 1.5 }).success).toBe(false);
  });

  test('publishes provider-portable minimum mutation property counts', () => {
    const catalog = builtCatalog();
    const taskUpdateTool = catalog.tools.find(tool => tool.name === 'task_update');
    const calendarAddTool = catalog.tools.find(tool => tool.name === CalendarToolName.Add);
    const calendarUpdateTool = catalog.tools.find(tool => tool.name === CalendarToolName.Update);

    expect(taskUpdateTool?.inputSchema).toMatchObject({ minProperties: 2 });
    expect(calendarAddTool?.inputSchema).toMatchObject({
      properties: {
        notifyMinutesBefore: {
          type: 'integer',
        },
      },
    });
    expect(calendarUpdateTool?.inputSchema).toMatchObject({ minProperties: 2 });
  });

  test('validates document and image read inputs without material aliases', () => {
    expect(documentReadInputSchema.safeParse({
      path: '/workspace/shared/report.pdf',
      maxPages: 10,
      maxOutputBytes: 200000,
    }).success).toBe(true);
    expect(imageReadInputSchema.safeParse({ path: '/workspace/shared/logo.png' }).success).toBe(true);

    expect(documentReadInputSchema.safeParse({ materialID: 'material-1' }).success).toBe(false);
    expect(documentReadInputSchema.safeParse({ path: '/workspace/shared/report.pdf', ocrMode: 'always' }).success).toBe(false);
    expect(documentReadInputSchema.safeParse({ path: '/workspace/shared/report.pdf', maxPages: 0 }).success).toBe(false);
    expect(documentReadInputSchema.safeParse({ path: '/workspace/shared/report.pdf', maxPages: 501 }).success).toBe(false);
    expect(documentReadInputSchema.safeParse({ path: '/workspace/shared/report.pdf', maxOutputBytes: 0 }).success).toBe(false);
    expect(documentReadInputSchema.safeParse({ path: '/workspace/shared/report.pdf', maxOutputBytes: 1 }).success).toBe(false);
    expect(imageReadInputSchema.safeParse({ materialID: 'material-1' }).success).toBe(false);
    expect(imageReadInputSchema.safeParse({ path: '/workspace/shared/logo.png', materialID: 'material-1' }).success).toBe(false);
  });

  test('requires exact document and image read result contracts', () => {
    const documentResult = {
      status: 'ok',
      path: '/workspace/shared/report.pdf',
      format: 'markdown',
      content: '# Report',
      warnings: [],
      truncated: false,
      backend: 'anydoc',
      model: '',
    };
    const imageResult = {
      status: 'ok',
      path: '/workspace/shared/logo.png',
      attachments: [{
        devicePath: '/workspace/shared/logo.png',
        filename: 'logo.png',
        contentType: 'image/png',
        sizeBytes: 3,
        contentBase64: 'YWJj',
      }],
    };

    expect(documentReadResultSchema.safeParse(documentResult).success).toBe(true);
    expect(imageReadResultSchema.safeParse(imageResult).success).toBe(true);
    expect(documentReadResultSchema.safeParse({ ...documentResult, warnings: undefined }).success).toBe(false);
    expect(documentReadResultSchema.safeParse({ ...documentResult, format: 'text' }).success).toBe(false);
    expect(documentReadResultSchema.safeParse({ ...documentResult, extra: true }).success).toBe(false);
    expect(imageReadResultSchema.safeParse({ ...imageResult, attachments: [{ ...imageResult.attachments[0], sizeBytes: -1 }] }).success).toBe(false);
    expect(imageReadResultSchema.safeParse({ ...imageResult, attachments: [{ ...imageResult.attachments[0], devicePath: undefined }] }).success).toBe(false);
    expect(imageReadResultSchema.safeParse({ ...imageResult, extra: true }).success).toBe(false);
  });

  test('says what every write changes, or why it names nothing', () => {
    const changesNoRecordItCanName: Record<string, string> = {
      browser_act: 'the device browser answers it and reports no effect',
      desktop_act: "the requester's own computer answers it and reports no effect",
      desktop_run: "the requester's own computer runs the command and answers its output, which names no record",
      mail_connection_start: 'it hands back a setup address and writes nothing',
      company_document_upload: 'it hands back an upload address; company_document_register records the document',
      company_image_upload: 'it hands back an upload address; company_info_set keeps the image',
      file_upload: 'it hands back upload addresses; the tool that sends the file reads it from there',
      crm_record_import: 'it writes many records in one call and names each one in its rows, which an effect cannot list',
      person_message_delete: 'it deletes every message one person wrote and answers how many, which an effect cannot list',
      host_session_stop: 'it stops every run in one session and answers how many, which an effect cannot list',
      notification_test_send: "it reaches the requester's own devices and writes nothing",
      secret_request: 'it hands the requester a page and writes nothing; the page keeps the secret through secret_add',
      connection_request: 'it hands the requester a page, and keeps their grant only when they consent, which an effect cannot say in advance',
    };
    const catalog = builtCatalog();
    const writes = catalog.tools.filter(tool => tool.sideEffectClass !== CapabilitySideEffect.Read
      && tool.sideEffectClass !== CapabilitySideEffect.Computation);

    const silent = writes.filter(tool => !tool.resultContract?.effects?.length).map(tool => tool.name).sort();

    expect(silent).toEqual(Object.keys(changesNoRecordItCanName).sort());
  });

  test('publishes mandatory read result contracts without effects', () => {
    const catalog = builtCatalog();
    const documentTool = catalog.tools.find(tool => tool.name === DocumentToolName.Read);
    const imageTool = catalog.tools.find(tool => tool.name === ImageToolName.Read);

    expect(documentTool?.resultContract?.effects).toEqual([]);
    expect(imageTool?.resultContract?.effects).toEqual([]);
    expect(documentTool?.resultContract?.schema.required).toEqual([
      'status', 'path', 'format', 'content', 'warnings', 'truncated',
    ]);
    expect(imageTool?.resultContract?.schema.required).toEqual(['status', 'path', 'attachments']);
    expect(documentTool?.inputSchema.properties).not.toHaveProperty('materialID');
    expect(imageTool?.inputSchema.properties).not.toHaveProperty('materialID');
  });

  test('returns a generated image as the attachment the agent delivers', () => {
    const generatedImage = {
      status: 'ok',
      path: '/workspace/shared/logo.png',
      attachments: [{
        devicePath: '/workspace/shared/logo.png',
        filename: 'logo.png',
        contentType: 'image/png',
        sizeBytes: 3,
        contentBase64: 'YWJj',
      }],
    };

    expect(capabilityToolResultSchema('image_generate')?.safeParse(generatedImage).success).toBe(true);
    expect(capabilityToolResultSchema('image_generate')?.safeParse({ ...generatedImage, attachments: [] }).success).toBe(false);
    expect(capabilityToolResultSchema('image_generate')?.safeParse({ error: 'no key', code: 'missing_openrouter_key', provider: 'openrouter' }).success).toBe(false);
  });
});

describe('the leave tools that write an entitlement and a return', () => {
  test('are both writes the record can set back, so neither asks first', () => {
    const catalog = builtCatalog();
    const grantTool = catalog.tools.find(tool => tool.name === 'leave_grant_set');
    const returnTool = catalog.tools.find(tool => tool.name === 'leave_return_early');

    expect(grantTool?.requiresApproval).toBeUndefined();
    expect(returnTool?.requiresApproval).toBeUndefined();
    expect(grantTool?.sideEffectClass).toBe(CapabilitySideEffect.WorkspaceWrite);
    expect(returnTool?.sideEffectClass).toBe(CapabilitySideEffect.WorkspaceWrite);
  });

  test('take a person for a grant and nobody for a return', () => {
    expect(leaveGrantSetInputSchema.safeParse({ personHint: '이샘플', days: 18 }).success).toBe(true);
    expect(leaveGrantSetInputSchema.safeParse({ days: 18 }).success).toBe(false);
    expect(leaveReturnEarlyInputSchema.safeParse({}).success).toBe(true);
    expect(leaveReturnEarlyInputSchema.safeParse({ personHint: '이샘플' }).success).toBe(false);
  });
});

describe('catalog descriptions stay messenger-neutral', () => {
  const namedMessengers = ['mattermost', 'buzz'];

  function stringsIn(value: unknown): string[] {
    if (typeof value === 'string') return [value];
    if (Array.isArray(value)) return value.flatMap(stringsIn);
    if (value !== null && typeof value === 'object') {
      return Object.values(value as Record<string, unknown>).flatMap(stringsIn);
    }
    return [];
  }

  test('no tool description names a messenger the way its adapter does', () => {
    const catalog = builtCatalog();
    const violations = catalog.tools.flatMap(tool =>
      stringsIn(tool)
        .filter(text => namedMessengers.some(messenger => text.toLowerCase().includes(messenger)))
        .map(text => `${tool.name}: "${text}"`)
    );

    expect(violations).toEqual([]);
  });
});

function inputNames(inputSchema: Record<string, unknown>): string[] {
  const properties = inputSchema.properties;
  if (typeof properties !== 'object' || properties === null) return [];
  return Object.keys(properties);
}
