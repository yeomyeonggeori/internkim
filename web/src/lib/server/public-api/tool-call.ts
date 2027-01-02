import { isHttpError } from '@sveltejs/kit';
import { z } from 'zod';
import { askWhoAnswersFor, type AttendanceAsked } from '$lib/server/ask-who-answers';
import { withTheLeaveChangeTold } from '$lib/server/tell-leave-change';
import { withTheAdministratorsToldOfAReport } from '$lib/server/tell-administrators-of-a-report';
import { removeTheReportedMessageFirst, type CompanyToolCall } from '$lib/server/remove-the-reported-message';
import { isTheReportAdd, reportAddedWithTheMessageRead } from '$lib/server/read-the-reported-message';
import { localeOf } from '$lib/i18n/locale';
import { taskChangesAnnouncedAs } from './task-announcement';
import { attendanceAnnouncedAs } from './attendance-announcement';
import { fullPublicAPIPermission, reachesPermission } from '$lib/public-api-permission';
import { announceRecordChanged, callCompany } from '$lib/server/public-api/company-call';
import { answererOfTool, isKeptInTheApp, objectTypesWrittenBy, permissionForTool, timeoutSecondOfTool, toolReachableBy } from '$lib/server/public-api/catalog';
import { toolsKeptInTheApp, toolsThePersonCallsThemself } from '$lib/server/public-api/catalog/kept-in-the-app';
import { refuseAttachmentsOutOfReach, uploadsNamedIn } from '$lib/server/public-api/named-attachments';
import type { ToolDescriptor } from '$lib/server/public-api/catalog';
import { previewToolOverTheRecord, recordRunsTheTool, runToolOverTheRecord } from '$lib/server/public-api/record';
import type { ToolPlace } from '$lib/server/public-api/record/company';
import { taskLabelGetToolName } from '$lib/server/public-api/catalog/labels';
import { messageReportedDeleteToolName } from '$lib/server/public-api/catalog/reports-and-blocks';
import { decidedTaskLabelsOf, type TaskLabelDecider } from '$lib/server/public-api/record/task-labels';
import { inputOfTheCall, inputTheHostWillRead } from '$lib/server/public-api/tool-input';
import { filesCarriedBy, type CarriedFile } from '$lib/server/public-api/carried-files';
import { assetStoreCredentialsOf } from '$lib/server/public-api/files';
import type { CallingMember } from '$lib/server/member-request';
import type { Environment } from '$lib/server/agent-request';
import { AccessRefused, AnswerLate, HostBehind, Refusal, TargetMissing, ToolOutOfReach, answerOfRefusal } from './refusal';

export type ToolCallAnswer = { status: number; body: unknown };

export const apiRequestCapability = 'person.api.request';

const secondsTheAnswerTravels = 15;

export const hostRefusalOfAToolItLacks = 'tool is not available for this token';

const refusedByTheHostSchema = z.object({ error: z.literal(hostRefusalOfAToolItLacks) });

const directoryChangedCapability = 'directory.changed';

const objectTypesTheCompanyMirrors = new Set(['circle', 'person', 'member_block', 'mail_account']);

export function descriptorTheTokenReaches(name: string, member: Pick<CallingMember, 'permission'>): ToolDescriptor {
	const descriptor = toolReachableBy(name, member.permission);
	if (!descriptor) {
		const known = toolReachableBy(name, fullPublicAPIPermission);
		if (!known) throw new TargetMissing(`no tool here goes by ${name}`);
		throw new AccessRefused(`this token may only ${member.permission}, and ${name} ${permissionForTool(known)}s`);
	}
	if (!reachesPermission(member.permission, permissionForTool(descriptor))) {
		throw new AccessRefused(`this token may not ${permissionForTool(descriptor)}`);
	}
	return descriptor;
}

function refuseALocalTool(name: string): void {
	if (answererOfTool(name) !== 'local') return;
	throw new ToolOutOfReach(`${name} is answered by a runtime beside the agent, which this API has no way to reach`);
}

function refuseAToolOnlyTheServerCalls(name: string): void {
	if (name !== messageReportedDeleteToolName) return;
	throw new ToolOutOfReach(`${name} is called only by conversation_report_update when an administrator removes a reported message`);
}

export function toolCalledByMember(
	place: ToolPlace,
	member: CallingMember,
	name: string,
	payload: Record<string, unknown>,
	query = ''
): Promise<ToolCallAnswer> {
	return answerOrRefusal(() => toolAnswered(place, member, name, payload, query));
}

export function toolPreviewedByMember(
	environment: Environment,
	member: CallingMember,
	name: string,
	payload: Record<string, unknown>
): Promise<ToolCallAnswer> {
	return answerOrRefusal(() => toolPreviewed(environment, member, name, payload));
}

function refuseAToolKeptInTheApp(name: string, member: Pick<CallingMember, 'isConnectedClient'>): void {
	if (!member.isConnectedClient || !isKeptInTheApp(name)) return;
	throw new ToolOutOfReach(`${name} is not called from here. ${toolsKeptInTheApp[name]}`);
}

function refuseTheAgentInThePersonsPlace(name: string, member: Pick<CallingMember, 'isAgentSession'>): void {
	if (!member.isAgentSession || !Object.hasOwn(toolsThePersonCallsThemself, name)) return;
	throw new AccessRefused(toolsThePersonCallsThemself[name]);
}

async function filesTheCallCarries(environment: Environment, member: CallingMember, payload: Record<string, unknown>): Promise<CarriedFile[]> {
	const carried = filesCarriedBy(payload, assetStoreCredentialsOf(environment).projectURL);
	return carried.length > 0 ? carried : uploadsNamedIn(member.caller, member, payload.input);
}

async function answerOrRefusal(answering: () => Promise<ToolCallAnswer>): Promise<ToolCallAnswer> {
	try {
		return await answering();
	} catch (refusal) {
		if (refusal instanceof Refusal) return answerOfRefusal(refusal);
		if (isHttpError(refusal)) return { status: refusal.status, body: refusal.body };
		throw refusal;
	}
}

async function toolPreviewed(environment: Environment, member: CallingMember, name: string, payload: Record<string, unknown>): Promise<ToolCallAnswer> {
	refuseAToolOnlyTheServerCalls(name);
	refuseAToolKeptInTheApp(name, member);
	refuseTheAgentInThePersonsPlace(name, member);
	descriptorTheTokenReaches(name, member);
	refuseAttachmentsOutOfReach(member, payload.input);
	return previewToolOverTheRecord(member.caller, member.record, member.memberID, name,
		payload.input, new Date(), await filesTheCallCarries(environment, member, payload), member.company);
}

async function toolAnswered(
	place: ToolPlace,
	member: CallingMember,
	name: string,
	payload: Record<string, unknown>,
	query: string
): Promise<ToolCallAnswer> {
	const { environment } = place;
	refuseALocalTool(name);
	refuseAToolOnlyTheServerCalls(name);
	refuseAToolKeptInTheApp(name, member);
	refuseTheAgentInThePersonsPlace(name, member);
	descriptorTheTokenReaches(name, member);
	refuseAttachmentsOutOfReach(member, payload.input);

	if (!recordRunsTheTool(name)) return companyToolAnswered(environment, member, name, payload, query);

	const callCompanyToolAsTheMember: CompanyToolCall = (toolName, input) => {
		descriptorTheTokenReaches(toolName, member);
		return companyToolAnswered(environment, member, toolName, { input }, '');
	};
	await removeTheReportedMessageFirst(member, name, inputOfTheCall(name, payload.input), callCompanyToolAsTheMember);
	const answered = isTheReportAdd(name)
		? await reportAddedWithTheMessageRead(member, inputOfTheCall(name, payload.input), callCompanyToolAsTheMember)
		: await runToolOverTheRecord(
				member.caller,
				member.record,
				member.memberID,
				name,
				payload.input,
				new Date(),
				taskLabelsDecidedByTheCompany(environment, member),
				await filesTheCallCarries(environment, member, payload),
				{ ...place, askTheCompany: callCompanyToolAsTheMember },
				taskChangesAnnouncedAs(environment, member.accessToken, place.backgroundWork),
				attendanceAnnouncedAs(environment, member.accessToken, place.backgroundWork),
				member.company,
				member
			);
	await tellWhatTheRecordChanged(place, member);
	if (answered.status < 300) await tellTheCompanyWhatItMirrorsChanged(environment, member, name);
	return {
		status: answered.status,
		body: await withTheAdministratorsToldOfAReport(
			{ environment, record: member.record, companyID: member.companyID, locale: localeOf(member.company?.locale) },
			name,
			answered.status,
			await withTheLeaveChangeTold(
				{ environment, record: member.record, companyID: member.companyID, memberID: member.memberID },
				name,
				inputOfTheCall(name, payload.input),
				await withTheCompanyTold(environment, member, name, inputOfTheCall(name, payload.input) as AttendanceAsked, answered.body)
			)
		)
	};
}

async function companyToolAnswered(
	environment: Environment,
	member: CallingMember,
	name: string,
	payload: Record<string, unknown>,
	query: string
): Promise<ToolCallAnswer> {
	const answer = await callCompany(environment, member.companyID, apiRequestCapability, {
		method: 'POST',
		path: `/tools/${name}/invoke`,
		query,
		permission: member.permission,
		requester: member.email,
		payload: { ...payload, input: inputTheHostWillRead(name, payload.input) }
	}, { timeoutSecond: timeoutSecondOfTool(name) + secondsTheAnswerTravels });
	if (answer.status === 504) {
		throw new AnswerLate(`${name} did not answer in time, and the work it started may still have taken effect. Look for what it did before calling it again.`);
	}
	if (refusedByTheHostSchema.safeParse(answer.body).success) {
		throw new HostBehind(`${name} is newer than the release the company's computer runs. An administrator updates it under Host in the app's settings.`);
	}
	return withTheHostRefusalJudged(answer);
}

const hostOutcomeSchema = z.object({ outcome: z.string() });

const statusOfARefusingHostOutcome = new Map([
	['failed', 422],
	['denied', 403]
]);

function withTheHostRefusalJudged(answer: ToolCallAnswer): ToolCallAnswer {
	if (answer.status >= 300) return answer;
	const answered = hostOutcomeSchema.safeParse(answer.body);
	const status = answered.success ? statusOfARefusingHostOutcome.get(answered.data.outcome) : undefined;
	return status ? { status, body: answer.body } : answer;
}

async function tellWhatTheRecordChanged(place: ToolPlace, member: CallingMember): Promise<void> {
	if (member.recordChanged.size === 0) return;
	const subjects = [...member.recordChanged];
	member.recordChanged.clear();
	const telling = announceRecordChanged(place.environment, member.companyID, subjects).catch((failure: unknown) =>
		console.error('record.change_untold', { companyID: member.companyID, subjects, failure })
	);
	if (place.backgroundWork) place.backgroundWork(telling);
	else await telling;
}

async function tellTheCompanyWhatItMirrorsChanged(environment: Environment, member: CallingMember, name: string) {
	if (!objectTypesWrittenBy(name).some((objectType) => objectTypesTheCompanyMirrors.has(objectType))) return;
	const answer = await callCompany(environment, member.companyID, directoryChangedCapability, {})
		.catch((refusal: unknown) => ({ status: 503, body: refusal }));
	if (answer.status >= 300) console.warn('directory.change_untold', { tool: name, status: answer.status, body: answer.body });
}

const askedAttendanceSchema = z.object({ result: z.object({ status: z.literal('asked'), backdated: z.boolean() }) });

async function withTheCompanyTold(
	environment: Environment,
	member: CallingMember,
	name: string,
	asked: AttendanceAsked,
	body: unknown
): Promise<unknown> {
	if (!askedAttendanceSchema.safeParse(body).success) return body;
	try {
		return {
			...(body as Record<string, unknown>),
			notified: await askWhoAnswersFor(environment, member.record, member.memberID, name, asked)
		};
	} catch (refusal) {
		const reason = refusal instanceof Error ? refusal.message : String(refusal);
		return { ...(body as Record<string, unknown>), notified: { failures: [reason] } };
	}
}

function taskLabelsDecidedByTheCompany(environment: Environment, member: CallingMember): TaskLabelDecider {
	return async (draft) => {
		const answer = await callCompany(environment, member.companyID, apiRequestCapability, {
			method: 'POST',
			path: `/tools/${taskLabelGetToolName}/invoke`,
			query: '',
			permission: member.permission,
			requester: member.email,
			payload: { input: draft }
		}).catch((refusal: unknown) => ({ status: 503, body: refusal }));
		const decided = answer.status === 200 ? decidedTaskLabelsOf(answer.body) : null;
		if (!decided) console.warn('task.labels_undecided', { status: answer.status, body: answer.body });
		return decided;
	};
}
