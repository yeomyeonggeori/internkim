import type { SupabaseClient } from './service-client.ts';
import { whoHearsTheClockOf, type Colleague } from './attendance-audience.ts';
import { endActivityOnOwnPhones, showClockOnOwnPhones } from './attendance-live-activity.ts';
import { colleaguesOfCompany } from './company-colleagues.ts';
import { refreshOwnWidgets, widgetClockOf } from './attendance-widget-refresh.ts';
import { pictureURLOfMember } from './member-directory.ts';
import { notifyMember, type Notification } from './notify-member.ts';
import { whoAnswersFor } from './who-answers.ts';
import { refuse } from './http.ts';
import type { PushKeys } from './push-keys.ts';

const secondsAShiftMayLast = 24 * 60 * 60;

export type Member = {
	id: string;
	name: string | null;
	company_id: string;
	timezone: string | null;
	is_admin?: boolean | null;
	can_read_the_company?: boolean | null;
	company: { timezone: string } | null;
};
export type ClockRow = { id: string; kind: string; location: string | null; occurred_at: string };
export type LeaveRow = { id: string; kind: string; starts_at: string; ends_at: string | null };

export type Announced = { told: number; reached: number };

export async function announceClock(
	caller: SupabaseClient,
	record: SupabaseClient,
	memberID: string,
	pushKeys: PushKeys,
	nowInSeconds: number,
	tellsColleagues: boolean,
	requestedTargetMemberID?: string,
	refreshOnly = false
): Promise<Announced> {
	const subjectMemberID = await authorizedClockSubject(record, memberID, requestedTargetMemberID);
	const notifiesColleagues = tellsColleagues && !refreshOnly && subjectMemberID === memberID;
	const clocked = await newestClock(subjectMemberID === memberID ? caller : record, subjectMemberID);
	if (!clocked || isStaleOpenClockIn(clocked, nowInSeconds)) {
		await endActivityOnOwnPhones(record, subjectMemberID, pushKeys, nowInSeconds);
		await refreshOwnWidgets(record, subjectMemberID, widgetClockOf(null), pushKeys, nowInSeconds);
		return { told: 0, reached: 0 };
	}

	const [announcer, announcerPicture] = await Promise.all([
		memberOf(record, subjectMemberID),
		pictureURLOfMember(record, subjectMemberID)
	]);
	const notification: Notification = {
		title: `${nameOf(announcer)} ${clocked.kind === 'clock_in' ? '출근' : '퇴근'}`,
		body: clockBody(clocked, zoneOf(announcer)),
		openPath: '/attendance/',
		tag: `attendance-${clocked.id}`,
		senderID: subjectMemberID,
		senderName: nameOf(announcer),
		icon: announcerPicture
	};
	const ownAlert = { title: clocked.kind === 'clock_in' ? '출근' : '퇴근', body: notification.body };
	await showClockOnOwnPhones(
		record,
		subjectMemberID,
		clocked,
		ownAlert,
		pushKeys,
		nowInSeconds,
		companyZoneOf(announcer),
		!refreshOnly
	);
	await refreshOwnWidgets(record, subjectMemberID, widgetClockOf(clocked), pushKeys, nowInSeconds);
	if (!notifiesColleagues) return { told: 0, reached: 0 };
	return tellEachExcept(record, announcer.company_id, subjectMemberID, 'attendance', notification, pushKeys, nowInSeconds);
}

export function isStaleOpenClockIn(clocked: ClockRow, nowInSeconds: number): boolean {
	if (clocked.kind !== 'clock_in') return false;
	const occurredSeconds = Math.floor(Date.parse(clocked.occurred_at) / 1000);
	if (!Number.isFinite(occurredSeconds)) return false;
	return nowInSeconds - occurredSeconds > secondsAShiftMayLast;
}

async function authorizedClockSubject(
	record: SupabaseClient,
	callerMemberID: string,
	requestedTargetMemberID?: string
): Promise<string> {
	if (!requestedTargetMemberID || requestedTargetMemberID === callerMemberID) return callerMemberID;
	const [actor, target] = await Promise.all([
		optionalMemberOf(record, callerMemberID),
		optionalMemberOf(record, requestedTargetMemberID)
	]);
	if (!actor || !target || !actor.is_admin || !actor.can_read_the_company || actor.company_id !== target.company_id) {
		refuse(403, 'refused');
	}
	return target.id;
}

export async function announceLeaveRequest(
	caller: SupabaseClient,
	record: SupabaseClient,
	memberID: string,
	pushKeys: PushKeys,
	nowInSeconds: number
): Promise<Announced> {
	const asked = await newestLeaveRequest(caller, memberID);
	if (!asked) return { told: 0, reached: 0 };

	const [announcer, announcerPicture] = await Promise.all([
		memberOf(record, memberID),
		pictureURLOfMember(record, memberID)
	]);
	const notification: Notification = {
		title: `휴가 신청: ${nameOf(announcer)}`,
		body: leaveBody(asked, zoneOf(announcer)),
		openPath: '/attendance/',
		tag: `leave-${asked.id}`,
		senderID: memberID,
		senderName: nameOf(announcer),
		icon: announcerPicture
	};
	return tellWhoAnswers(record, announcer.company_id, memberID, notification, pushKeys, nowInSeconds);
}

async function newestClock(client: SupabaseClient, memberID: string): Promise<ClockRow | null> {
	const { data, error } = await client
		.from('attendance')
		.select('id, kind, location, occurred_at')
		.eq('member_id', memberID)
		.is('deleted_at', null)
		.order('occurred_at', { ascending: false })
		.limit(1)
		.maybeSingle<ClockRow>();
	if (error) throw new Error(error.message);
	return data;
}

async function newestLeaveRequest(caller: SupabaseClient, memberID: string): Promise<LeaveRow | null> {
	const { data, error } = await caller
		.from('leave')
		.select('id, kind, starts_at, ends_at')
		.eq('member_id', memberID)
		.eq('status', 'requested')
		.order('starts_at', { ascending: false })
		.limit(1)
		.maybeSingle<LeaveRow>();
	if (error) throw new Error(error.message);
	return data;
}

async function optionalMemberOf(record: SupabaseClient, memberID: string): Promise<Member | null> {
	const { data, error } = await record
		.from('member')
		.select('id, name, company_id, timezone, is_admin, can_read_the_company, company (timezone)')
		.eq('id', memberID)
		.maybeSingle<Member>();
	if (error) throw new Error(error.message);
	return data;
}

async function memberOf(record: SupabaseClient, memberID: string): Promise<Member> {
	const found = await optionalMemberOf(record, memberID);
	if (!found) throw new Error(`member ${memberID} not found`);
	return found;
}

export function companyZoneOf(member: Member): string {
	const timeZone = member.company?.timezone ?? '';
	if (!timeZone) throw new Error(`member ${member.id} belongs to no company with a time zone`);
	return timeZone;
}

export function zoneOf(member: Member): string {
	const timeZone = member.timezone ?? member.company?.timezone ?? '';
	if (!timeZone) throw new Error(`member ${member.id} keeps no time zone and belongs to no company with one`);
	return timeZone;
}

async function tellEachExcept(
	record: SupabaseClient,
	companyID: string,
	announcerID: string,
	category: 'attendance',
	notification: Notification,
	pushKeys: PushKeys,
	nowInSeconds: number
): Promise<Announced> {
	const listeners = whoHearsTheClockOf(announcerID, await colleaguesOf(record, companyID));
	return tellEach(record, listeners, category, notification, pushKeys, nowInSeconds);
}

async function tellWhoAnswers(
	record: SupabaseClient,
	companyID: string,
	announcerID: string,
	notification: Notification,
	pushKeys: PushKeys,
	nowInSeconds: number
): Promise<Announced> {
	const answering = await whoAnswersFor(record, companyID, announcerID);
	return tellEach(record, answering, 'leave', notification, pushKeys, nowInSeconds);
}

async function colleaguesOf(record: SupabaseClient, companyID: string): Promise<Colleague[]> {
	const colleagues = await colleaguesOfCompany(record, companyID);
	return colleagues.map((colleague) => ({
		id: colleague.id,
		teamID: colleague.teamID,
		supervisorID: colleague.supervisorID,
		attendanceReach: colleague.notificationSettings.attendanceReach
	}));
}

async function tellEach(
	record: SupabaseClient,
	memberIDs: string[],
	category: 'attendance' | 'leave',
	notification: Notification,
	pushKeys: PushKeys,
	nowInSeconds: number
): Promise<Announced> {
	let told = 0;
	let reached = 0;
	for (const memberID of memberIDs) {
		const delivery = await notifyMember(record, memberID, category, notification, pushKeys, nowInSeconds);
		if (!delivery.silent) told += 1;
		reached += delivery.reached;
	}
	return { told, reached };
}

function nameOf(member: Member): string {
	return (member.name ?? '').trim() || '누군가';
}

export function clockBody(clocked: ClockRow, timeZone: string): string {
	const where = (clocked.location ?? '').trim();
	const at = clockTime(clocked.occurred_at, timeZone);
	if (where && at) return `${where} · ${at}`;
	return where || at;
}

function clockTime(occurredAt: string, timeZone: string): string {
	const moment = new Date(occurredAt);
	if (Number.isNaN(moment.getTime())) return '';
	return new Intl.DateTimeFormat('en-GB', {
		timeZone,
		hour: '2-digit',
		minute: '2-digit',
		hourCycle: 'h23'
	}).format(moment);
}

export function leaveBody(asked: LeaveRow, timeZone: string): string {
	const starts = dayOf(asked.starts_at, timeZone);
	const ends = lastDayOff(asked.ends_at, timeZone);
	const when = ends > starts ? `${starts} ~ ${ends}` : starts;
	return [asked.kind, when].filter((part) => part !== '').join(' ');
}

function dayOf(value: string, timeZone: string): string {
	const moment = new Date(value);
	if (Number.isNaN(moment.getTime())) return '';
	return new Intl.DateTimeFormat('en-CA', {
		timeZone,
		year: 'numeric',
		month: '2-digit',
		day: '2-digit'
	}).format(moment);
}

function lastDayOff(endsAt: string | null, timeZone: string): string {
	if (endsAt === null) return '';
	const ended = new Date(endsAt);
	if (Number.isNaN(ended.getTime())) return '';
	return dayOf(new Date(ended.getTime() - 1).toISOString(), timeZone);
}
