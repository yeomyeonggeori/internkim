import type { Tool } from '@modelcontextprotocol/sdk/types.js';

// This reviewed list is also the call allowlist. A new catalog operation is
// unavailable on the read-only endpoint until it has a public description.
const presentations = new Map<string, [title: string, description: string]>([
	["schedule_list", ["List schedules", "Lists the requester's scheduled reminders and recurring tasks by status, newest first. A cursor indicates more schedules."]],
	["task_list", ["List workspace tasks", "Lists tasks by person, status, week, and search terms, most recently changed first. The default view is the requester's work for the current week. Counts and a cursor describe the matching results."]],
	["task_get", ["Read a task", "Returns the full record for one existing task, including the note beneath its title."]],
	["task_board_get", ["Read a weekly task board", "Returns visible cards for one board week, including undated and overdue carry-over work and direct-child progress across weeks. Counts and pagination cover that board selection."]],
	["person_list", ["List company members", "Lists members by name, email, and team, with their mention, role, manager, and start date where available. requesterID identifies the current member. Results are paginated."]],
	["team_list", ["List teams", "Returns the company organization chart in display order with the parent and member count for each team."]],
	["event_list", ["List calendar events", "Lists calendar entries in a time window for the requester, named people, or the company. Personal results include events attended and company-open events. Each entry includes its source. Approved leave is read-only. Results are paginated."]],
	["calendar_subscription_get", ["Check calendar subscription", "Reports whether a company calendar subscription feed exists. The feed address is only disclosed when it is created."]],
	["leave_list", ["List leave requests", "Lists leave in the selected date range for the requester, named people, or the company. Results include registered leave types and a cursor when another page is available."]],
	["leave_balance", ["Read leave balances", "Returns yearly leave balances for the requester or selected people, with approved days and days awaiting a decision. Granted and remaining days are null for unlimited entitlements, and every count is null for balances the requester cannot view."]],
	["attendance_work_status_get", ["Read worked hours", "Returns hours worked against the company's work hours for a day, week, or month: the target, time worked, time remaining, overtime, night work, and counts of late, early, and incomplete days. Defaults to the requester. Colleagues' hours follow the company's team view setting."]],
	["attendance_list", ["List attendance records", "Lists clock-ins and clock-outs in the company time zone, by default for the requester over the last 30 days. Pages run from newer to older and each page is ordered oldest first. Rows include manual-entry reasons and previous dates or times where available. The result includes the server time and backdating threshold."]],
	["message_context", ["Read conversation context", "Returns the current conversation, thread, requester, and agent identities from the company messenger."]],
	["message_search", ["Find company messages", "Finds or reads messages in a selected conversation or thread. Keyword matches carry an excerpt; without keywords, or by exact message IDs, messages carry their full text. Each names its author and includes files, reactions, mentions, and any question the agent asked. Results follow the requester's access and page backward from the newest."]],
	["channel_list", ["List messenger channels", "Lists channels the requester has joined and open channels they can join, with each channel's exact ID, current name, description, and visibility. Archived channels are included on request. Results are paginated."]],
	["channel_get", ["Read one channel", "Returns the members of a channel with their roles, the requester's own role, the channel's description and visibility, and the circle it belongs to. Members are listed only to someone in the channel."]],
	["channel_webhook_list", ["List channel webhooks", "Lists the webhooks of a channel the requester manages: the name of each, the member who took its address, whether they left the company, and when it was last used. Addresses are never returned."]],
	["conversation_list", ["List recent conversations", "Lists the requester's recent messenger conversations with the agent, with one colleague, or in a channel, newest first. Each entry has its kind, name, and unread count, with the person ID of a colleague and the visibility of a channel. Hidden conversations are included on request. Results are paginated."]],
	["web_search", ["Search the public web", "Returns ranked public web results with snippets."]],
	["web_fetch", ["Read public web pages", "Returns text from up to ten public URLs. Localhost and private network addresses are blocked."]],
	["company_document_list", ["List company documents", "Lists permitted data room documents newest first with their numbers, counterparties, file paths, summaries, and categories. Filters include category, type, counterparty, and keyword."]],
	["company_document_search", ["Search company documents", "Ranks permitted company documents against a natural-language query using titles, counterparties, summaries, and document types."]],
	["company_document_download", ["Get a document download link", "Returns a download URL valid for an hour for an existing original or named derivative. Category permissions and the share's download setting control access."]],
	["company_info_get", ["Read the company profile", "Returns the company's registered identity, contact details, bank details, and local legal attributes in the requested language or the company's working language. missingFields identifies incomplete core fields. The source also supports attached profile, seal, and logo files."]],
	["company_metric_list", ["List company metrics", "Lists company metrics by period, optionally filtered by metric key and year range."]],
	["company_record_list", ["List company history and assets", "Lists company history and asset records newest first, optionally filtered by category or keyword."]],
	["company_equity_list", ["Read the equity ledger", "Returns holdings and percentage ownership as of the requested date."]],
	["company_model_rule_list", ["List model rules", "Lists what must not reach a model provider, by name: regex rules whose matches are masked, and Jev rules whose described content blocks a message or is only logged. Available to company administrators."]],
	["secret_list", ["List my secrets", "Lists the requester's own secrets by name: what each is for, the one place it may be used, its readable fields such as a username, and the labels of its withheld fields. Withheld values are never returned."]],
	["plugin_list", ["List installed plugins", "Lists the plugins the company installed with the repository and commit each was read at, the external servers it reaches and the scopes a person grants them, the tools accepted from those servers, and its skills."]],
	["plugin_directory_list", ["List installable plugins", "Lists the plugins the company's directory offers to install by name, or those of another git repository laid out the same way, each with its version and the version the company installed."]],
	["dataroom_links_get", ["List data room share links", "Lists the requester's data room share links. Administrators can also see links created by other employees. Access codes are omitted."]],
	["company_document_classify", ["Classify a company document", "Classifies the supplied title and document text or summary against permitted data room categories. Returns a leaf category code or X when the classification is ambiguous."]],
	["dataroom_get", ["Read the data room", "Returns permitted data room categories and company-page fields, including which fields appear publicly. Parent-category grants include current and future children."]],
	["task_invitation_list", ["List external task invitations", "Lists open invitations allowing external viewers to read tasks for named businesses, including acceptance dates. Available to company administrators."]],
	["circle_list", ["List company circles", "Lists company circles with their members and permitted data room categories. Each circle has a shared memory. Parent-category access includes child categories."]],
	["crm_organization_list", ["List CRM organizations", "Lists customer, partner, and supplier organizations and the owners of those relationships."]],
	["crm_contact_list", ["List CRM contacts", "Lists external contacts at organizations the company deals with, including their contact details."]],
	["crm_opportunity_list", ["List sales opportunities", "Lists deals with their stage, value, and associated work."]],
	["crm_activity_list", ["List CRM activity", "Lists work recorded against organizations and deals, newest first, with the labels and colors used in the CRM."]],
	["crm_vocabulary_get", ["Read CRM vocabulary", "Returns the configured organization types, sales pipelines, and deal stages with their meanings."]],
	["company_settings_get", ["Read company settings", "Returns the company name, country, language, time zone, base currency, work locations, annual leave allowance, attendance visibility settings, and optional profile image URL."]],
	["company_holiday_list", ["List company holidays", "Lists company holidays in date order. Annual holidays appear in each requested calendar year. For a period, also returns every day off in it, including the country's public holidays."]],
	["attendance_work_policy_get", ["Read work schedules", "Returns the current and historical working-hours policies with their effective dates. Includes employee-specific hours and daily minimums where they differ from the company default."]],
	["attendance_leave_policy_get", ["Read leave policy", "Returns the leave year start and configured leave types, including paid status, entitlements, and allowed fractions of a day."]],
	["company_credits_get", ["Read company AI credits", "Returns the funding source, period end, per-seat credits, remaining subscription and purchased credits, per-member limit, and the requester's spending. Administrators can also view billed seats and member spending."]],
	["notification_settings_get", ["Read notification settings", "Returns the requester's configured notification categories, muted conversations, and whose attendance or completed tasks trigger notifications. Each category indicates whether the requester can change it."]],
	["mail_connection_status", ["Check email connection", "Reports whether the requester's email account is connected and, when asked, whether its mail servers let it sign in."]],
	["mail_mailbox_list", ["List email folders", "Lists the requester's mailbox folders with their names, unread counts, and total message counts."]],
	["mail_message_list", ["List mailbox messages", "Returns one page of messages in a mailbox folder."]],
	["mail_message_read", ["Read an email", "Returns the full contents of one message identified by its mailbox name and IMAP UID."]],
	["mail_attachment_read", ["Read an email attachment", "Returns the base64-encoded bytes of one attachment, identified by its mailbox name, message UID, and the part number the read message lists. Parts over 25 MiB are refused."]],
	["mail_message_search", ["Search email", "Searches email by keyword, sender, or subject and returns matching messages with their mailbox UIDs."]],
	["host_diagnostics_get", ["Read host diagnostics", "Returns existing work-history records, model exchanges, recorded turn inputs, connector events, service logs, or request metrics. Detail views require a recorded ID. Available to company administrators."]],
	["host_version_get", ["Read host version", "Returns the installed host version, release channel, update method, latest stable release, and previous stable release. Available to company members."]],
	["persona_identity_get", ["Read the agent identity", "Returns the company's agent names, primary name, handle, role, creature, emoji, and introduction."]],
	["persona_profile_get", ["Read my agent preferences", "Returns the requester's interaction preferences, tone, reply language, morning briefing schedule, and weekly reporting schedule."]],
	["persona_principles_get", ["Read agent working principles", "Lists revisions of the company agent's operating principles, tone, and reply language, oldest first. The last revision is in effect."]],
	["persona_learning_get", ["Read agent learning settings", "Returns the learning settings, active-skill limit and count, and the skills visible to the requester, including retired skills."]],
]);

const fieldDescriptions: [fields: string[], description: string][] = [
	[["schedule_list.cursor", "task_list.cursor", "task_board_get.cursor", "person_list.cursor", "event_list.cursor", "leave_list.cursor", "attendance_list.cursor", "attendance_work_status_get.cursor", "channel_list.cursor", "conversation_list.cursor"], "Pagination cursor from the previous page. Absent on the first page."],
	[["task_list.everyWeek"], "Includes all weeks, ignoring weekFrom and weekTo."],
	[["task_list.opportunityHint", "task_board_get.opportunityHint"], "Deal name or exact opportunity ID. Restricts results to work on that deal."],
	[["task_list.organizationHint", "task_board_get.organizationHint"], "Organization name or exact organization ID. Restricts results to work for that organization."],
	[["task_list.personHints", "task_board_get.personHints", "event_list.personHints", "leave_list.personHints", "leave_balance.personHints", "attendance_list.personHints", "attendance_work_status_get.personHints"], "People by name, job title without honorific or particle, email, @handle, or person ID. Defaults to the requester. Mutually exclusive with scope."],
	[["task_list.query", "task_board_get.query"], "Keyword matched against task titles and notes. Dates, weeks, and people have separate filters."],
	[["task_list.scope", "task_board_get.scope"], "Defaults to the requester's tasks. all includes accessible company tasks. Mutually exclusive with personHints."],
	[["task_list.status", "task_board_get.status"], "Optional task status filter. The default includes every status."],
	[["task_list.weekFrom"], "First week as an offset from this week, with 0 for this week, -1 for last week, and 1 for next week. With both week bounds absent the range is this week."],
	[["task_list.weekTo"], "Last week as an offset from this week. With both week bounds absent the range is this week."],
	[["task_get.taskHint"], "Existing task ID or exact current title. An ambiguous title returns matching candidates."],
	[["person_list.teamHint"], "Exact team ID or current organization name. Includes child organizations. Ambiguous names return candidates."],
	[["event_list.scope"], "Defaults to the requester's events. all includes accessible company events. Mutually exclusive with personHints."],
	[["event_list.weekFrom"], "First week relative to the current week. Zero is this week, -1 is last week, and 1 is next week. Week offsets are an alternative to date bounds."],
	[["leave_list.scope"], "Defaults to the requester's leave. all includes accessible company leave records. Mutually exclusive with personHints."],
	[["leave_balance.scope"], "Defaults to the requester's balance. all includes company leave balances subject to access. Mutually exclusive with personHints."],
	[["attendance_list.handWrittenOnly"], "Restricts results to records entered or changed manually. Such records carry a reason, an original date and time, or both. The default includes live clock entries."],
	[["attendance_list.scope"], "Defaults to the requester's attendance. all includes accessible company attendance. Mutually exclusive with personHints."],
	[["message_search.channelID"], "Exact identifier of the channel to search."],
	[["message_search.cursor"], "Continuation cursor for the same conversation search and filters. Absent on the first page."],
	[["message_search.messageIDs"], "Exact message IDs whose complete text is returned, in place of keyword match previews."],
	[["message_search.threadMessageID"], "Any message of the thread to read or search. It identifies the conversation, so no channel or person is given with it."],
	[["message_search.changedSince"], "RFC 3339 time, such as readAt of an earlier result. Restricts results to messages posted, edited, or reacted to since then."],
	[["message_search.personHint"], "Direct-message counterpart's name, job title without honorific or particle, email, @handle, or person ID."],
	[["web_fetch.allowedDomains"], "Optional domain allowlist. URLs on other domains return an error."],
	[["web_fetch.maxContentTokens"], "Soft output limit in tokens per URL. Defaults to 50000 and is limited to 100000."],
	[["company_document_download.documentHint"], "Existing document ID, document number, or exact current title."],
	[["mail_connection_status.checkSignIn"], "Also signs in to the mail servers and reports whether they accept the account. The default reads the saved settings only."],
	[["mail_message_read.mailbox"], "IMAP mailbox folder containing the message, such as INBOX."],
	[["mail_message_read.uid"], "Existing IMAP message UID in the specified mailbox."],
	[["mail_attachment_read.mailbox"], "IMAP mailbox folder containing the message, such as INBOX."],
	[["mail_attachment_read.messageUID"], "Existing IMAP message UID in the specified mailbox."],
	[["mail_attachment_read.partID"], "Part number of one attachment the read message lists, such as 2 or 1.2."],
];

const publicFieldDescriptions = new Map<string, string>();
for (const [fields, description] of fieldDescriptions) {
	for (const field of fields) publicFieldDescriptions.set(field, description);
}

export function publicReadOnlyTool({ name, inputSchema }: Tool): Tool | undefined {
	const presentation = presentations.get(name);
	if (!presentation) return undefined;
	const [title, description] = presentation;
	const properties = Object.fromEntries(Object.entries(inputSchema.properties ?? {}).map(([field, schema]) => {
		const fieldDescription = publicFieldDescriptions.get(`${name}.${field}`);
		if (fieldDescription === undefined || !schema || typeof schema !== 'object' || Array.isArray(schema)) {
			return [field, schema];
		}
		return [field, { ...schema, description: fieldDescription }];
	}));
	return {
		name,
		title,
		description,
		inputSchema: { ...inputSchema, properties },
		annotations: { title, readOnlyHint: true, destructiveHint: false }
	};
}
