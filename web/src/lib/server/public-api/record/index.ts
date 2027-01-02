import type { SupabaseClient } from '@supabase/supabase-js';
import { attendanceAdd, attendanceChangesPageGet, attendanceDelete, attendanceList, attendanceUpdate } from './attendance-tools';
import { currentAttendance } from './current-attendance';
import { teamAttendance, legacyTeamAttendance } from './team-attendance';
import { exchangeRatesOf } from '$lib/server/configured-exchange-rates';
import { recordContextOf, type PeopleRead, type RecordCompany, type RecordContext, type ToolBearer, type ToolPlace } from './company';
import type { TaskChangeAnnouncer } from './task-change';
import type { AttendanceAnnouncer } from './attendance-announcement';
import {
	attendanceLeavePolicyGet,
	attendanceLeavePolicySet,
	attendanceWorkPolicyGet,
	attendanceWorkPolicySet,
	companyHolidayAdd,
	companyHolidayDelete,
	companyHolidayList,
	companyHolidayUpdate,
	companyInfoGet,
	companyInfoSet,
	companySettingsGet,
	companySettingsUpdate
} from './company-tools';
import { companyImageUpload } from './service-files';
import { companyInvoiceList, companyTopUpGet } from './billing-tools';
import { companyCreditsGet } from './company-credits';
import { companyFileStorageGet } from './company-file-storage';
import { fileUpload } from './file-upload';
import { mailConnectionUpdate } from './mail-connection-tools';
import { personPictureSet } from './person-picture-tools';
import { crmActivityList, crmActivitySave } from './crm-activity-tools';
import {
	crmContactAdd,
	crmContactArchive,
	crmContactList,
	crmContactUpdate,
	crmOpportunityAdd,
	crmOpportunityArchive,
	crmOpportunityList,
	crmOpportunityMove,
	crmOpportunityUpdate,
	crmOrganizationAdd,
	crmOrganizationArchive,
	crmOrganizationList,
	crmOrganizationUpdate,
	crmVocabularyGet,
	crmVocabularySet
} from './crm-tools';
import { crmRecordImport } from './crm-import-tools';
import { crmImportRecordsOf, crmRecordImportPreview } from './crm-import-file';
import type { CarriedFile } from '../carried-files';
import {
	companyDocumentDownload,
	companyDocumentList,
	companyDocumentRegister,
	companyDocumentRecall,
	companyDocumentSearch,
	companyDocumentUpdate,
	companyDocumentUpload,
	companyMetricList,
	companyMetricRecord,
	companyRecordAdd,
	companyRecordDelete,
	companyRecordList,
	companyRecordUpdate
} from './company-ledger-tools';
import { companyEquityAdd, companyEquityDelete, companyEquityList } from './company-equity-tools';
import { companyModelRuleAdd, companyModelRuleDelete, companyModelRuleList, companyModelRuleUpdate } from './model-rule-tools';
import { secretAdd, secretDelete, secretList, secretSealingKeyGet } from './secret-tools';
import { pluginDelete, pluginList, pluginServerGet, pluginSet } from './plugin-tools';
import { conversationReportAdd, conversationReportList, conversationReportUpdate } from './report-tools';
import { conversationBlockAdd, conversationBlockDelete, conversationBlockList } from './block-tools';
import {
	eventAdd,
	eventDelete,
	eventList,
	eventUpdate
} from './event-tools';
import { calendarSubscriptionAdd, calendarSubscriptionDelete, calendarSubscriptionGet } from './calendar-subscription';
import {
	conversationMute,
	conversationUnmute,
	notificationSettingsGet,
	notificationSettingsSet,
	notificationTestSend
} from './notification-tools';
import { hostComputerDelete, hostComputerList, hostComputerUpdate } from './host-computer-tools';
import { personConnectedAppDelete, personConnectedAppList, personTokenDelete, personTokenList } from './person-access-tools';
import { speechSettingsGet, speechSettingsSet } from './speech-settings-tools';
import { speechSettingsGetInputSchema, speechSettingsSetInputSchema } from '../catalog/speech';
import { channelWebhookDelete, channelWebhookList } from './channel-webhook-tools';
import { channelWebhookDeleteInputSchema, channelWebhookListInputSchema } from '../catalog/channel-webhook';
import type { CompanyToolCall } from '$lib/server/remove-the-reported-message';
import { channelOrderGet, channelOrderSet, channelPin, channelUnpin } from './channel-order-tools';
import { personConsentAdd, personConsentGet } from './consent-tools';
import { personAccountDelete } from './person-account-tools';
import { personTimeZoneUpdate } from './person-time-zone-tools';
import {
	leaveBalance,
	leaveDecide,
	leaveDelete,
	leaveGrantSet,
	leaveList,
	leaveRequest,
	leaveReturnEarly,
	leaveUpdate
} from './leave-tools';
import { personAdministratorUpdate, personInvite, personList, personPasswordReset, personUpdate, personWithdraw } from './people-tools';
import { companyDataRoomGet, companyDataRoomCategorySet, companyDataRoomFieldSet, companyDataRoomFieldNameSet,
	companyDataRoomPublicationUpdate,
	companyDataRoomLinksGet, companyDataRoomLinkCreate, companyDataRoomLinkRevoke } from './data-room';
import { taskInvite, taskInvitationDelete, taskInvitationList } from './task-invitation';
import {
	companyCircleChannelAdd, companyCircleChannelDelete, companyCircleList, companyCircleMemberSet, companyCircleSet
} from './circle';
import { taskAdd, taskDelete, taskGet, taskList, taskBoard, taskRelationshipGet, taskPeriod, taskUpdate, taskVocabularySet } from './task-tools';
import { taskReportGet } from './task-report';
import { leaveWorkingDaysGet } from './leave-working-days';
import { attendanceWorkStatusGet } from './work-status';
import { currencyConversionGet, currencyList } from './currency-tools';
import { dataRoomCompanyGet, dataRoomPreviewGet } from './data-room-shown';
import { teamAdd, teamDelete, teamList, teamUpdate } from './team-tools';
import {
	companyHolidayDeleteTarget,
	companyRecordDeleteTarget,
	crmContactArchiveTarget,
	crmOpportunityArchiveTarget,
	crmOrganizationArchiveTarget,
	eventDeleteTarget,
	personTarget,
	taskDeleteTarget,
	type PreviewedTarget
} from './preview';
import { leavesTaskLabelsUndecided, type TaskLabelDecider } from './task-labels';
import { answererOfTool, toolNamesAnsweredBy } from '../catalog';
import { capabilityToolResultSchema, legacyAttendanceListResultSchema } from '../catalog/tools';
import { readWithNullAsAbsent } from '../null-as-absent';
import { sentencesOfSchemaRefusal } from '../schema-sentences';
import { Refusal, answerOfRefusal } from '../refusal';
import { attendanceAddInputSchema, attendanceChangesPageGetInputSchema, attendanceCurrentGetInputSchema, attendanceDeleteInputSchema, attendanceListInputSchema, attendanceUpdateInputSchema, calendarAddInputSchema, calendarDeleteInputSchema, calendarListInputSchema, calendarUpdateInputSchema, leaveBalanceInputSchema, leaveDecideInputSchema, leaveDeleteInputSchema, leaveGrantSetInputSchema, leaveListInputSchema, leaveRequestInputSchema, leaveReturnEarlyInputSchema, leaveUpdateInputSchema, taskAddInputSchema, taskBoardInputSchema, taskDeleteInputSchema, taskGetInputSchema, taskListInputSchema, taskRelationshipGetInputSchema, taskPeriodListInputSchema, taskUpdateInputSchema } from '../catalog/tools';
import { taskVocabularySetInputSchema } from '../catalog/labels';
import { taskReportGetInputSchema } from '../catalog/task-report';
import { leaveWorkingDaysGetInputSchema } from '../catalog/leave-working-days';
import { attendanceWorkStatusGetInputSchema } from '../catalog/work-status';
import { currencyConversionGetInputSchema, currencyListInputSchema } from '../catalog/currency';
import { dataRoomCompanyGetInputSchema, dataRoomPreviewGetInputSchema } from '../catalog/data-room-shown';
import { taskInvitationDeleteInputSchema, taskInvitationListInputSchema, taskInviteInputSchema } from '../catalog/task-invitation';
import { calendarSubscriptionInputSchema } from '../catalog/calendar-subscription';
import { personAdministratorUpdateInputSchema, personInviteInputSchema, personListInputSchema, personPasswordResetInputSchema, personTimeZoneUpdateInputSchema, personUpdateInputSchema, personWithdrawInputSchema, teamAddInputSchema, teamDeleteInputSchema, teamListInputSchema, teamUpdateInputSchema } from '../catalog/people';
import { attendanceTeamPageInputSchema } from '$lib/attendance/team-page';
import { attendanceLeavePolicyGetInputSchema, attendanceLeavePolicySetInputSchema, attendanceWorkPolicyGetInputSchema, attendanceWorkPolicySetInputSchema, companyHolidayAddInputSchema, companyHolidayDeleteInputSchema, companyHolidayListInputSchema, companyHolidayUpdateInputSchema, companySettingsGetInputSchema, companySettingsUpdateInputSchema } from '../catalog/settings';
import { companyInvoiceListInputSchema, companyTopUpGetInputSchema } from '../catalog/billing';
import { companyCreditsGetInputSchema } from '../catalog/credits';
import { hostComputerDeleteInputSchema, hostComputerListInputSchema, hostComputerUpdateInputSchema } from '../catalog/host-computer';
import { personConnectedAppDeleteInputSchema, personConnectedAppListInputSchema, personTokenDeleteInputSchema, personTokenListInputSchema } from '../catalog/person-access';
import { companyFileStorageGetInputSchema } from '../catalog/file-storage';
import { fileUploadInputSchema } from '../catalog/file-upload';
import { mailConnectionUpdateInputSchema } from '../catalog/mail';
import { personPictureSetInputSchema } from '../catalog/person-picture';
import { companyModelRuleAddInputSchema, companyModelRuleDeleteInputSchema, companyModelRuleListInputSchema, companyModelRuleUpdateInputSchema } from '../catalog/model-rule';
import { secretAddInputSchema, secretDeleteInputSchema, secretListInputSchema, secretSealingKeyGetInputSchema } from '../catalog/secret';
import { pluginDeleteInputSchema, pluginListInputSchema, pluginServerGetInputSchema, pluginSetInputSchema } from '../catalog/plugin';
import { conversationBlockListInputSchema, conversationBlockMemberInputSchema, conversationReportAddInputSchema, conversationReportListInputSchema, conversationReportUpdateInputSchema } from '../catalog/reports-and-blocks';
import { companyDocumentDownloadInputSchema, companyDocumentListInputSchema, companyDocumentRegisterInputSchema, companyDocumentSearchInputSchema, companyDocumentUpdateInputSchema, companyDocumentUploadInputSchema, companyEquityAddInputSchema, companyEquityDeleteInputSchema, companyEquityListInputSchema, companyImageUploadInputSchema, companyInfoGetInputSchema, companyInfoSetInputSchema, companyMetricListInputSchema, companyMetricRecordInputSchema, companyRecordAddInputSchema, companyRecordDeleteInputSchema, companyRecordListInputSchema, companyRecordUpdateInputSchema } from '../catalog/company';
import { recallSourceInputSchema } from '../catalog/protocol';
import { circleChannelAddInputSchema, circleChannelDeleteInputSchema, circleListInputSchema, circleMemberSetInputSchema, circleSetInputSchema } from '../catalog/circle';
import { dataRoomCategorySetInputSchema, dataRoomFieldNameSetInputSchema, dataRoomFieldSetInputSchema, dataRoomGetInputSchema, dataRoomLinksGetInputSchema, dataRoomPublicationUpdateInputSchema } from '../catalog/data-room';
import { dataRoomLinkInputSchema, dataRoomLinkRevokeSchema } from '$lib/data-room/links';
import { conversationMuteInputSchema, notificationSettingsGetInputSchema, notificationSettingsSetInputIntentSchema, notificationTestSendInputSchema } from '../catalog/notifications';
import { channelOrderGetInputSchema, channelOrderSetInputSchema, channelPinInputSchema } from '../catalog/channel-order';
import { personConsentAddInputSchema, personConsentGetInputSchema } from '../catalog/consent';
import { personAccountDeleteInputSchema } from '../catalog/person-account';
import { crmActivityListInputSchema, crmActivitySaveInputSchema, crmContactAddInputSchema, crmContactArchiveInputSchema, crmContactListInputSchema, crmContactUpdateInputSchema, crmOpportunityAddInputSchema, crmOpportunityArchiveInputSchema, crmOpportunityListInputSchema, crmOpportunityMoveInputSchema, crmOpportunityUpdateInputSchema, crmOrganizationAddInputSchema, crmOrganizationArchiveInputSchema, crmOrganizationListInputSchema, crmOrganizationUpdateInputSchema, crmRecordImportInputSchema, crmVocabularyGetInputSchema, crmVocabularySetInputSchema } from '../catalog/crm';
import type { z } from 'zod';
import { inputOfTheCall, parsedToolInput } from '../tool-input';

type CallCarried = {
	files: CarriedFile[];
	place?: ToolPlace;
	bearer?: ToolBearer;
	announceTaskChange?: TaskChangeAnnouncer;
	announceAttendance?: AttendanceAnnouncer;
};
type RecordToolRun<Input> = (context: RecordContext, input: Input, carried: CallCarried) => unknown;
type RecordToolPreview<Input> = (
	context: RecordContext,
	input: Input,
	files: CarriedFile[]
) => Promise<PreviewedTarget | null>;
type ReadsPeople<Input> = (input: Input) => PeopleRead;
type RecordReach = { caller: SupabaseClient; context: () => Promise<RecordContext> };
type BoundRecordTool = {
	peopleRead: PeopleRead;
	includeTeams?: boolean;
	run: (reach: RecordReach, carried: CallCarried) => unknown;
	preview?: (context: RecordContext, files: CarriedFile[]) => Promise<PreviewedTarget | null>;
};
type RecordTool = { inputSchema: z.ZodType; boundTo: (asked: unknown) => BoundRecordTool };

function recordTool<Input>(
	inputSchema: z.ZodType<Input>,
	readsPeople: ReadsPeople<Input>,
	run: RecordToolRun<Input>,
	preview?: RecordToolPreview<Input>,
	includeTeams = false
): RecordTool {
	return {
		inputSchema,
		boundTo: (asked) => {
			const input = parsedToolInput(inputSchema, asked);
			const runWith: BoundRecordTool['run'] = async (reach, carried) => run(await reach.context(), input, carried);
			const peopleRead = readsPeople(input);
			if (!preview) return { peopleRead, includeTeams, run: runWith };
			return { peopleRead, includeTeams, run: runWith, preview: (context, files) => preview(context, input, files) };
		}
	};
}

function callerTool<Input>(inputSchema: z.ZodType<Input>, run: (caller: SupabaseClient, input: Input) => unknown): RecordTool {
	return {
		inputSchema,
		boundTo: (asked) => {
			const input = parsedToolInput(inputSchema, asked);
			return { peopleRead: 'nobody', run: (reach) => run(reach.caller, input) };
		}
	};
}

const everyone = (): PeopleRead => 'everyone';

const requester = (): PeopleRead => 'requester';

const nobody = (): PeopleRead => 'nobody';

const exactPersonID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

function thePersonNamedByIDOrEveryone(input: { personHints?: string[]; scope?: string }): PeopleRead {
	const hints = (input.personHints ?? []).filter((hint) => hint.trim() !== '');
	if (hints.length === 0 && input.scope !== 'all') return 'requester';
	if (hints.length === 1 && exactPersonID.test(hints[0])) return { personIDs: hints };
	return 'everyone';
}

function theRequesterOrEveryone(input: { personHints?: string[]; scope?: string }): PeopleRead {
	return thePersonNamedByIDOrEveryone(input) === 'requester' ? 'requester' : 'everyone';
}

function peopleAnAttendanceChangesPageReads(input: { personHints?: string[] }): PeopleRead {
	return (input.personHints ?? []).some((hint) => hint.trim() !== '') ? 'everyone' : 'nobody';
}

function peopleAnAttendancePageReads(input: z.infer<typeof attendanceListInputSchema>): PeopleRead {
	if (input.handWrittenOnly === true && input.pageOffset !== undefined) return peopleAnAttendanceChangesPageReads(input);
	return thePersonNamedByIDOrEveryone(input);
}

function peopleAPersonHintReads(input: { personHint?: string }): PeopleRead {
	return input.personHint ? 'everyone' : 'nobody';
}

function peopleAnOwnerHintReads(input: { ownerPersonHint?: string }): PeopleRead {
	return input.ownerPersonHint?.trim() ? 'everyone' : 'nobody';
}

function peopleAnAttendanceChangeReads(input: { undoOnly?: boolean }): PeopleRead {
	return input.undoOnly === true ? 'nobody' : 'everyone';
}

function placeTheAppAnswersAt(name: string, place: ToolPlace | undefined): ToolPlace {
	if (!place) throw new Error(`${name} names an address in the app, and this call did not say where the app answers`);
	return place;
}

function theCompanyAskedBy(name: string, place: ToolPlace | undefined): CompanyToolCall {
	if (!place?.askTheCompany) throw new Error(`${name} asks the company's computer who manages the channel, and this call brought no way to ask`);
	return place.askTheCompany;
}

function theBearerOf(name: string, bearer: ToolBearer | undefined): ToolBearer {
	if (!bearer) throw new Error(`${name} answers by what the caller holds, and this call did not say`);
	return bearer;
}

const toolsOverTheRecord: Record<string, RecordTool> = {
	task_add: recordTool(taskAddInputSchema, everyone, (context, input, { announceTaskChange }) => taskAdd(context, input, announceTaskChange)),
	task_update: recordTool(taskUpdateInputSchema, everyone, (context, input, { announceTaskChange }) => taskUpdate(context, input, announceTaskChange)),
	task_list: recordTool(taskListInputSchema, everyone, (context, input) => taskList(context, input)),
	task_board_get: recordTool(taskBoardInputSchema, everyone, (context, input) => taskBoard(context, input)),
	task_period_list: recordTool(taskPeriodListInputSchema, everyone, (context, input) => taskPeriod(context, input)),
	task_report_get: recordTool(taskReportGetInputSchema, everyone, (context, input) => taskReportGet(context, input)),
	task_get: recordTool(taskGetInputSchema, everyone, (context, input) => taskGet(context, input)),
	task_relationship_get: recordTool(taskRelationshipGetInputSchema, everyone, (context, input) => taskRelationshipGet(context, input)),
	task_delete: recordTool(taskDeleteInputSchema, nobody, (context, input) => taskDelete(context, input), taskDeleteTarget),
	task_vocabulary_set: recordTool(taskVocabularySetInputSchema, nobody, (context, input) => taskVocabularySet(context, input)),
	task_invite: recordTool(taskInviteInputSchema, requester, (context, input, { place }) => taskInvite(context, input, placeTheAppAnswersAt('task_invite', place))),
	task_invitation_list: recordTool(taskInvitationListInputSchema, nobody, (context) => taskInvitationList(context)),
	task_invitation_delete: recordTool(taskInvitationDeleteInputSchema, nobody, (context, input) => taskInvitationDelete(context, input)),
	event_add: recordTool(calendarAddInputSchema, everyone, (context, input) => eventAdd(context, input)),
	event_update: recordTool(calendarUpdateInputSchema, everyone, (context, input) => eventUpdate(context, input)),
	event_list: recordTool(calendarListInputSchema, everyone, (context, input) => eventList(context, input)),
	event_delete: recordTool(calendarDeleteInputSchema, nobody, (context, input) => eventDelete(context, input), eventDeleteTarget),
	calendar_subscription_get: recordTool(calendarSubscriptionInputSchema, nobody, (context) => calendarSubscriptionGet(context)),
	calendar_subscription_add: recordTool(calendarSubscriptionInputSchema, nobody, (context, _input, { place }) =>
		calendarSubscriptionAdd(context, placeTheAppAnswersAt('calendar_subscription_add', place))),
	calendar_subscription_delete: recordTool(calendarSubscriptionInputSchema, nobody, (context) => calendarSubscriptionDelete(context)),
	person_list: recordTool(personListInputSchema, everyone, (context, input) => personList(context, input), undefined, true),
	person_update: recordTool(personUpdateInputSchema, everyone, (context, input, { bearer }) => personUpdate(context, input, bearer), undefined, true),
	person_administrator_update: recordTool(personAdministratorUpdateInputSchema, everyone, (context, input) => personAdministratorUpdate(context, input), personTarget, true),
	person_time_zone_update: recordTool(personTimeZoneUpdateInputSchema, nobody, (context, input) => personTimeZoneUpdate(context, input)),
	person_picture_set: recordTool(personPictureSetInputSchema, nobody, (context, input, { place }) => personPictureSet(context, input, place?.environment ?? {})),
	person_invite: recordTool(personInviteInputSchema, requester, (context, input, { bearer }) => personInvite(context, input, bearer)),
	person_withdraw: recordTool(personWithdrawInputSchema, everyone, (context, input) => personWithdraw(context, input), personTarget),
	person_password_reset: recordTool(personPasswordResetInputSchema, everyone, (context, input) => personPasswordReset(context, input), personTarget),
	team_list: recordTool(teamListInputSchema, everyone, (context) => teamList(context), undefined, true),
	team_add: recordTool(teamAddInputSchema, everyone, (context, input) => teamAdd(context, input), undefined, true),
	team_update: recordTool(teamUpdateInputSchema, everyone, (context, input) => teamUpdate(context, input), undefined, true),
	team_delete: recordTool(teamDeleteInputSchema, nobody, (context, input) => teamDelete(context, input), undefined, true),
	leave_list: recordTool(leaveListInputSchema, thePersonNamedByIDOrEveryone, (context, input) => leaveList(context, input)),
	leave_working_days_get: recordTool(leaveWorkingDaysGetInputSchema, nobody, (context, input) => leaveWorkingDaysGet(context, input)),
	leave_balance: recordTool(leaveBalanceInputSchema, theRequesterOrEveryone, (context, input) => leaveBalance(context, input)),
	leave_request: recordTool(leaveRequestInputSchema, everyone, (context, input, { announceAttendance }) => leaveRequest(context, input, announceAttendance)),
	leave_update: recordTool(leaveUpdateInputSchema, everyone, (context, input) => leaveUpdate(context, input)),
	leave_delete: recordTool(leaveDeleteInputSchema, everyone, (context, input) => leaveDelete(context, input)),
	leave_decide: recordTool(leaveDecideInputSchema, everyone, (context, input) => leaveDecide(context, input)),
	leave_grant_set: recordTool(leaveGrantSetInputSchema, everyone, (context, input) => leaveGrantSet(context, input)),
	leave_return_early: recordTool(leaveReturnEarlyInputSchema, nobody, (context, input, { announceAttendance }) => leaveReturnEarly(context, input, announceAttendance)),
	attendance_work_status_get: recordTool(attendanceWorkStatusGetInputSchema, theRequesterOrEveryone, (context, input) => attendanceWorkStatusGet(context, input)),
	attendance_list: recordTool(attendanceListInputSchema, peopleAnAttendancePageReads, async (context, input) => legacyAttendanceListResultSchema.parse(await attendanceList(context, input))),
	attendance_changes_page_get: recordTool(attendanceChangesPageGetInputSchema, peopleAnAttendanceChangesPageReads, (context, input) => attendanceChangesPageGet(context, input)),
	attendance_current_get: callerTool(attendanceCurrentGetInputSchema, (caller) => currentAttendance(caller)),
	attendance_team_page_get: callerTool(attendanceTeamPageInputSchema, legacyTeamAttendance),
	attendance_team_dashboard_get: callerTool(attendanceTeamPageInputSchema, teamAttendance),
	attendance_add: recordTool(attendanceAddInputSchema, peopleAPersonHintReads, (context, input, { announceAttendance }) => attendanceAdd(context, input, announceAttendance)),
	attendance_update: recordTool(attendanceUpdateInputSchema, peopleAnAttendanceChangeReads, (context, input, { announceAttendance }) => attendanceUpdate(context, input, announceAttendance)),
	attendance_delete: recordTool(attendanceDeleteInputSchema, peopleAnAttendanceChangeReads, (context, input, { announceAttendance }) => attendanceDelete(context, input, announceAttendance)),
	attendance_work_policy_get: recordTool(attendanceWorkPolicyGetInputSchema, nobody, (context) => attendanceWorkPolicyGet(context)),
	attendance_work_policy_set: recordTool(attendanceWorkPolicySetInputSchema, nobody, (context, input) => attendanceWorkPolicySet(context, input)),
	attendance_leave_policy_get: recordTool(attendanceLeavePolicyGetInputSchema, nobody, (context) => attendanceLeavePolicyGet(context)),
	attendance_leave_policy_set: recordTool(attendanceLeavePolicySetInputSchema, nobody, (context, input) => attendanceLeavePolicySet(context, input)),
	company_settings_get: recordTool(companySettingsGetInputSchema, nobody, (context, input) => companySettingsGet(context, input)),
	company_settings_update: recordTool(companySettingsUpdateInputSchema, nobody, (context, input) => companySettingsUpdate(context, input)),
	company_credits_get: recordTool(companyCreditsGetInputSchema, everyone, (context) => companyCreditsGet(context)),
	company_file_storage_get: recordTool(companyFileStorageGetInputSchema, nobody, (context) => companyFileStorageGet(context)),
	company_info_get: recordTool(companyInfoGetInputSchema, nobody, (context, input) => companyInfoGet(context, input)),
	company_info_set: recordTool(companyInfoSetInputSchema, everyone, (context, input) => companyInfoSet(context, input)),
	file_upload: recordTool(fileUploadInputSchema, nobody, fileUpload),
	mail_connection_update: recordTool(mailConnectionUpdateInputSchema, nobody, mailConnectionUpdate),
	company_image_upload: recordTool(companyImageUploadInputSchema, nobody, (context, input) => companyImageUpload(context, input)),
	company_holiday_list: recordTool(companyHolidayListInputSchema, nobody, (context, input) => companyHolidayList(context, input)),
	company_holiday_add: recordTool(companyHolidayAddInputSchema, nobody, (context, input) => companyHolidayAdd(context, input)),
	company_holiday_update: recordTool(companyHolidayUpdateInputSchema, nobody, (context, input) => companyHolidayUpdate(context, input)),
	company_holiday_delete: recordTool(companyHolidayDeleteInputSchema, nobody, (context, input) => companyHolidayDelete(context, input), companyHolidayDeleteTarget),
	company_metric_record: recordTool(companyMetricRecordInputSchema, nobody, (context, input) => companyMetricRecord(context, input)),
	company_metric_list: recordTool(companyMetricListInputSchema, nobody, (context, input) => companyMetricList(context, input)),
	company_record_add: recordTool(companyRecordAddInputSchema, nobody, (context, input) => companyRecordAdd(context, input)),
	company_record_list: recordTool(companyRecordListInputSchema, nobody, (context, input) => companyRecordList(context, input)),
	company_record_update: recordTool(companyRecordUpdateInputSchema, nobody, (context, input) => companyRecordUpdate(context, input)),
	company_record_delete: recordTool(companyRecordDeleteInputSchema, nobody, (context, input) => companyRecordDelete(context, input), companyRecordDeleteTarget),
	company_equity_add: recordTool(companyEquityAddInputSchema, nobody, (context, input) => companyEquityAdd(context, input)),
	company_equity_list: recordTool(companyEquityListInputSchema, requester, (context, input) => companyEquityList(context, input)),
	company_equity_delete: recordTool(companyEquityDeleteInputSchema, nobody, (context, input) => companyEquityDelete(context, input)),
	company_model_rule_list: recordTool(companyModelRuleListInputSchema, requester, (context) => companyModelRuleList(context)),
	company_model_rule_add: recordTool(companyModelRuleAddInputSchema, requester, (context, input) => companyModelRuleAdd(context, input)),
	company_model_rule_update: recordTool(companyModelRuleUpdateInputSchema, requester, (context, input) => companyModelRuleUpdate(context, input)),
	company_model_rule_delete: recordTool(companyModelRuleDeleteInputSchema, requester, (context, input) => companyModelRuleDelete(context, input)),
	secret_sealing_key_get: recordTool(secretSealingKeyGetInputSchema, nobody, (context) => secretSealingKeyGet(context)),
	secret_add: recordTool(secretAddInputSchema, requester, (context, input) => secretAdd(context, input)),
	secret_list: recordTool(secretListInputSchema, nobody, (context) => secretList(context)),
	secret_delete: recordTool(secretDeleteInputSchema, requester, (context, input) => secretDelete(context, input)),
	plugin_set: recordTool(pluginSetInputSchema, requester, (context, input) => pluginSet(context, input)),
	plugin_list: recordTool(pluginListInputSchema, nobody, (context) => pluginList(context)),
	plugin_server_get: recordTool(pluginServerGetInputSchema, nobody, (context, input) => pluginServerGet(context, input)),
	plugin_delete: recordTool(pluginDeleteInputSchema, requester, (context, input) => pluginDelete(context, input)),
	company_document_register: recordTool(companyDocumentRegisterInputSchema, nobody, (context, input) => companyDocumentRegister(context, input)),
	company_document_list: recordTool(companyDocumentListInputSchema, nobody, (context, input) => companyDocumentList(context, input)),
	company_document_search: recordTool(companyDocumentSearchInputSchema, nobody, (context, input) => companyDocumentSearch(context, input)),
	company_document_recall: recordTool(recallSourceInputSchema, nobody, (context, input) => companyDocumentRecall(context, input)),
	company_document_update: recordTool(companyDocumentUpdateInputSchema, nobody, (context, input) => companyDocumentUpdate(context, input)),
	company_document_upload: recordTool(companyDocumentUploadInputSchema, nobody, (context, input) => companyDocumentUpload(context, input)),
	company_document_download: recordTool(companyDocumentDownloadInputSchema, nobody, (context, input) => companyDocumentDownload(context, input)),
	circle_list: recordTool(circleListInputSchema, nobody, (context) => companyCircleList(context)),
	circle_update: recordTool(circleSetInputSchema, nobody, (context, input) => companyCircleSet(context, input)),
	circle_member_update: recordTool(circleMemberSetInputSchema, nobody, (context, input) => companyCircleMemberSet(context, input)),
	circle_channel_add: recordTool(circleChannelAddInputSchema, nobody, (context, input) => companyCircleChannelAdd(context, input)),
	circle_channel_delete: recordTool(circleChannelDeleteInputSchema, nobody, (context, input) => companyCircleChannelDelete(context, input)),
	dataroom_get: recordTool(dataRoomGetInputSchema, nobody, (context) => companyDataRoomGet(context)),
	dataroom_links_get: recordTool(dataRoomLinksGetInputSchema, nobody, (context) => companyDataRoomLinksGet(context)),
	dataroom_link_add: recordTool(dataRoomLinkInputSchema, nobody, (context, input, { place }) =>
		companyDataRoomLinkCreate(context, input, placeTheAppAnswersAt('dataroom_link_add', place))),
	dataroom_company_get: recordTool(dataRoomCompanyGetInputSchema, nobody, (context, input) => dataRoomCompanyGet(context, input)),
	dataroom_preview_get: recordTool(dataRoomPreviewGetInputSchema, nobody, (context, input) => dataRoomPreviewGet(context, input)),
	currency_list: recordTool(currencyListInputSchema, nobody, (_context, _input, { place }) => currencyList(exchangeRatesOf(place?.environment ?? {}))),
	currency_conversion_get: recordTool(currencyConversionGetInputSchema, nobody, (_context, input, { place }) =>
		currencyConversionGet(exchangeRatesOf(place?.environment ?? {}), input)),
	dataroom_link_delete: recordTool(dataRoomLinkRevokeSchema, nobody, (context, input) => companyDataRoomLinkRevoke(context, input)),
	dataroom_category_update: recordTool(dataRoomCategorySetInputSchema, nobody, (context, input) => companyDataRoomCategorySet(context, input)),
	dataroom_field_update: recordTool(dataRoomFieldSetInputSchema, nobody, (context, input) => companyDataRoomFieldSet(context, input)),
	dataroom_field_name_update: recordTool(dataRoomFieldNameSetInputSchema, nobody, (context, input) => companyDataRoomFieldNameSet(context, input)),
	dataroom_publication_update: recordTool(dataRoomPublicationUpdateInputSchema, nobody, (context, input) => companyDataRoomPublicationUpdate(context, input)),
	notification_settings_get: recordTool(notificationSettingsGetInputSchema, requester, (context) => notificationSettingsGet(context)),
	notification_settings_set: recordTool(notificationSettingsSetInputIntentSchema, requester, (context, input) => notificationSettingsSet(context, input)),
	notification_test_send: recordTool(notificationTestSendInputSchema, nobody, (_context, _input, { bearer, place }) =>
		notificationTestSend(theBearerOf('notification_test_send', bearer), placeTheAppAnswersAt('notification_test_send', place))),
	conversation_mute: recordTool(conversationMuteInputSchema, nobody, (context, input) => conversationMute(context, input)),
	speech_settings_get: recordTool(speechSettingsGetInputSchema, nobody, (context) => speechSettingsGet(context)),
	speech_settings_set: recordTool(speechSettingsSetInputSchema, nobody, (context, input) => speechSettingsSet(context, input)),
	conversation_unmute: recordTool(conversationMuteInputSchema, nobody, (context, input) => conversationUnmute(context, input)),
	conversation_report_add: recordTool(conversationReportAddInputSchema, nobody, (context, input) => conversationReportAdd(context, input)),
	conversation_report_list: recordTool(conversationReportListInputSchema, everyone, (context, input) => conversationReportList(context, input)),
	conversation_report_update: recordTool(conversationReportUpdateInputSchema, requester, (context, input) => conversationReportUpdate(context, input)),
	conversation_block_add: recordTool(conversationBlockMemberInputSchema, nobody, (context, input) => conversationBlockAdd(context, input)),
	conversation_block_delete: recordTool(conversationBlockMemberInputSchema, nobody, (context, input) => conversationBlockDelete(context, input)),
	conversation_block_list: recordTool(conversationBlockListInputSchema, everyone, (context, input) => conversationBlockList(context, input)),
	person_consent_get: recordTool(personConsentGetInputSchema, nobody, (context) => personConsentGet(context)),
	person_consent_add: recordTool(personConsentAddInputSchema, nobody, (context) => personConsentAdd(context)),
	person_token_list: recordTool(personTokenListInputSchema, nobody, (context, input, { bearer }) =>
		personTokenList(context, input, theBearerOf('person_token_list', bearer))),
	person_token_delete: recordTool(personTokenDeleteInputSchema, nobody, (context, input, { bearer }) =>
		personTokenDelete(context, input, theBearerOf('person_token_delete', bearer))),
	person_connected_app_list: recordTool(personConnectedAppListInputSchema, nobody, (context, input, { bearer, place }) =>
		personConnectedAppList(context, input, theBearerOf('person_connected_app_list', bearer), placeTheAppAnswersAt('person_connected_app_list', place))),
	person_connected_app_delete: recordTool(personConnectedAppDeleteInputSchema, nobody, (context, input, { bearer, place }) =>
		personConnectedAppDelete(context, input, theBearerOf('person_connected_app_delete', bearer), placeTheAppAnswersAt('person_connected_app_delete', place))),
	host_computer_list: recordTool(hostComputerListInputSchema, nobody, (context) => hostComputerList(context)),
	host_computer_update: recordTool(hostComputerUpdateInputSchema, nobody, (context, input) => hostComputerUpdate(context, input)),
	host_computer_delete: recordTool(hostComputerDeleteInputSchema, nobody, (context, input) => hostComputerDelete(context, input)),
	company_invoice_list: recordTool(companyInvoiceListInputSchema, nobody, (context, input, { place }) =>
		companyInvoiceList(context, input, placeTheAppAnswersAt('company_invoice_list', place))),
	company_top_up_get: recordTool(companyTopUpGetInputSchema, nobody, (context, _input, { place }) =>
		companyTopUpGet(context, placeTheAppAnswersAt('company_top_up_get', place))),
	person_account_delete: recordTool(personAccountDeleteInputSchema, nobody, (context) => personAccountDelete(context)),
	channel_order_get: recordTool(channelOrderGetInputSchema, nobody, (context) => channelOrderGet(context)),
	channel_order_set: recordTool(channelOrderSetInputSchema, nobody, (context, input) => channelOrderSet(context, input)),
	channel_webhook_list: recordTool(channelWebhookListInputSchema, nobody, (context, input, { place }) =>
		channelWebhookList(context, input, theCompanyAskedBy('channel_webhook_list', place))),
	channel_webhook_delete: recordTool(channelWebhookDeleteInputSchema, nobody, (context, input, { place }) =>
		channelWebhookDelete(context, input, theCompanyAskedBy('channel_webhook_delete', place))),
	channel_pin: recordTool(channelPinInputSchema, nobody, (context, input) => channelPin(context, input)),
	channel_unpin: recordTool(channelPinInputSchema, nobody, (context, input) => channelUnpin(context, input)),
	crm_organization_list: recordTool(crmOrganizationListInputSchema, nobody, (context, input) => crmOrganizationList(context, input)),
	crm_organization_add: recordTool(crmOrganizationAddInputSchema, peopleAnOwnerHintReads, (context, input) => crmOrganizationAdd(context, input)),
	crm_organization_update: recordTool(crmOrganizationUpdateInputSchema, peopleAnOwnerHintReads, (context, input) => crmOrganizationUpdate(context, input)),
	crm_organization_archive: recordTool(crmOrganizationArchiveInputSchema, nobody, (context, input) => crmOrganizationArchive(context, input), crmOrganizationArchiveTarget),
	crm_contact_list: recordTool(crmContactListInputSchema, nobody, (context, input) => crmContactList(context, input)),
	crm_contact_add: recordTool(crmContactAddInputSchema, nobody, (context, input) => crmContactAdd(context, input)),
	crm_contact_update: recordTool(crmContactUpdateInputSchema, nobody, (context, input) => crmContactUpdate(context, input)),
	crm_contact_archive: recordTool(crmContactArchiveInputSchema, nobody, (context, input) => crmContactArchive(context, input), crmContactArchiveTarget),
	crm_opportunity_list: recordTool(crmOpportunityListInputSchema, nobody, (context, input) => crmOpportunityList(context, input)),
	crm_opportunity_add: recordTool(crmOpportunityAddInputSchema, peopleAnOwnerHintReads, (context, input) => crmOpportunityAdd(context, input)),
	crm_opportunity_update: recordTool(crmOpportunityUpdateInputSchema, peopleAnOwnerHintReads, (context, input) => crmOpportunityUpdate(context, input)),
	crm_opportunity_move: recordTool(crmOpportunityMoveInputSchema, nobody, (context, input, { place }) =>
		crmOpportunityMove(context, input, exchangeRatesOf(place?.environment ?? {}))),
	crm_opportunity_archive: recordTool(crmOpportunityArchiveInputSchema, nobody, (context, input) => crmOpportunityArchive(context, input), crmOpportunityArchiveTarget),
	crm_vocabulary_get: recordTool(crmVocabularyGetInputSchema, nobody, (context) => crmVocabularyGet(context)),
	crm_vocabulary_set: recordTool(crmVocabularySetInputSchema, nobody, (context, input) => crmVocabularySet(context, input)),
	crm_record_import: recordTool(
		crmRecordImportInputSchema,
		everyone,
		async (context, input, { files }) => crmRecordImport(context, await crmImportRecordsOf(input, files)),
		(context, input, files) => crmRecordImportPreview(context, input, files)
	),
	crm_activity_list: recordTool(crmActivityListInputSchema, nobody, (context, input) => crmActivityList(context, input)),
	crm_activity_save: recordTool(crmActivitySaveInputSchema, everyone, (context, input) => crmActivitySave(context, input))
};

export function recordRunsTheTool(name: string): boolean {
	return answererOfTool(name) === 'record';
}

export function recordToolsWithoutAnImplementation(): string[] {
	return toolsTheRecordAnswers().filter((name) => !Object.hasOwn(toolsOverTheRecord, name));
}

export function toolsTheRecordRuns(): string[] {
	return Object.keys(toolsOverTheRecord);
}

export function inputSchemaTheRecordReads(name: string): z.ZodType | undefined {
	return toolsOverTheRecord[name]?.inputSchema;
}

export function toolsTheRecordAnswers(): string[] {
	return toolNamesAnsweredBy('record');
}

export type ToolAnswer = { status: number; body: unknown };

export async function previewToolOverTheRecord(
	caller: SupabaseClient,
	accountDirectory: SupabaseClient,
	requesterID: string,
	name: string,
	input: unknown,
	now: Date,
	files: CarriedFile[] = [],
	resolvedCompany?: RecordCompany
): Promise<ToolAnswer> {
	const tool = toolsOverTheRecord[name];
	if (!tool) return { status: 200, body: { tool: name, target: null } };

	try {
		const { preview, peopleRead } = tool.boundTo(inputOfTheCall(name, input));
		if (!preview) return { status: 200, body: { tool: name, target: null } };
		const context = await recordContextOf(
			caller,
			accountDirectory,
			requesterID,
			now,
			leavesTaskLabelsUndecided,
			peopleRead,
			false,
			resolvedCompany
		);
		return { status: 200, body: { tool: name, target: await preview(context, files) } };
	} catch (refusal) {
		return refusalAnswer(name, refusal);
	}
}

export async function runToolOverTheRecord(
	caller: SupabaseClient,
	accountDirectory: SupabaseClient,
	requesterID: string,
	name: string,
	input: unknown,
	now: Date,
	decideTaskLabels: TaskLabelDecider,
	files: CarriedFile[] = [],
	place?: ToolPlace,
	announceTaskChange?: TaskChangeAnnouncer,
	announceAttendance?: AttendanceAnnouncer,
	resolvedCompany?: RecordCompany,
	bearer?: ToolBearer
): Promise<ToolAnswer> {
	const tool = toolsOverTheRecord[name];
	if (!tool) return { status: 404, body: { error: `no tool here goes by ${name}` } };

	try {
		const { run, peopleRead, includeTeams } = tool.boundTo(inputOfTheCall(name, input));
		const context = () =>
			recordContextOf(
				caller,
				accountDirectory,
				requesterID,
				now,
				decideTaskLabels,
				peopleRead,
				includeTeams === true,
				resolvedCompany
			);
		const result = await run({ caller, context }, { files, place, bearer, announceTaskChange, announceAttendance });
		noteWhereTheAnswerLeftItsContract(name, result);
		return { status: 200, body: { tool: name, result } };
	} catch (refusal) {
		return refusalAnswer(name, refusal);
	}
}

// The contract these tools answer under is written here, and a device reads it
// through a copy that arrives only with an OTA release, so this is the only
// side that can be fixed when an answer and the contract disagree. A device
// that refused the disagreement would report it to a machine that can do
// nothing but refuse, and would take every record tool on the fleet down until
// the next release; capabilityd therefore reads the answer by name and leaves
// the judgement here (#1486).
//
// Naming it is the whole job. The answer still goes out: the record has
// already been written by the time this runs, and losing a completed write to
// a fault no caller can fix trades one defect for a worse one. The suites hold
// the same answers to the same schema through heldToTheContract, so a shape a
// test covers fails before it ships and a shape only production reaches is
// named in the log with the field that broke.
function noteWhereTheAnswerLeftItsContract(name: string, result: unknown): void {
	const schema = capabilityToolResultSchema(name);
	if (!schema) return;
	const parsed = schema.safeParse(readWithNullAsAbsent(schema, result));
	if (parsed.success) return;
	console.error(
		`tool.answer_left_its_contract: tool=${name} ${sentencesOfSchemaRefusal(parsed.error.issues, result, 'result')}`
	);
}

function refusalAnswer(name: string, refusal: unknown): ToolAnswer {
	if (refusal instanceof Refusal) return answerOfRefusal(refusal);
	console.error('tool.failed', { tool: name, failure: refusal });
	const reason = refusal instanceof Error ? refusal.message : String(refusal);
	return { status: 500, body: { error: `${name} failed: ${reason}` } };
}
