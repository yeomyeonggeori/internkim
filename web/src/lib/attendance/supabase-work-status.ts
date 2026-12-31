import { timeZoneOfPerson } from '$lib/person-time-zone';
import {
	approvedLeaveBetween,
	attendanceBetween,
	companyDirectory,
	companySettings,
	everyAttendanceOf,
	leaveOf,
	orderablePersonOf,
	type RecordCompanySettings,
	type RecordDirectory,
	type RecordPerson
} from '$lib/attendance/attendance-record';
import { shiftedDay } from '$lib/attendance/supabase-work-status-range';
import { workPoliciesByMember } from '$lib/attendance/supabase-work-policy';
import { answeredWorkPolicy } from '$lib/attendance/supabase-work-policy-settings';
import { attendanceHolidayDates } from '$lib/attendance/attendance-holidays';
import {
	coveredDaysOf,
	type SupabaseWorkStatusInputs,
	type SupabaseWorkStatusMember
} from '$lib/attendance/employee-work-status';
import type { AttendanceSummaryRecords } from './attendance-summary-records';
import type { AttendanceWorkStatusRequest } from '../../routes/attendance/attendance-api';

export function workStatusMemberOf(person: RecordPerson): SupabaseWorkStatusMember {
	return { ...orderablePersonOf(person), is_admin: person.isAdmin === true };
}

export async function supabaseWorkStatusInputs(
	requests: AttendanceWorkStatusRequest[],
	providedSummaryRecords?: AttendanceSummaryRecords,
    scopedPerson?: RecordPerson
): Promise<SupabaseWorkStatusInputs> {
	const requestNow = new Date();
	const summaryRecords = providedSummaryRecords?.readScope === 'mine' ? undefined : providedSummaryRecords;
	const settingsRequest = summaryRecords ? Promise.resolve(summaryRecords.settings) : companySettings();
	const directoryRequest = scopedPerson ? Promise.resolve({requesterID: scopedPerson.personID, count:1, people:[scopedPerson]}) : summaryRecords ? Promise.resolve(summaryRecords.directory) : companyDirectory();
	const policiesRequest = answeredWorkPolicy().then(workPoliciesByMember);
	const [settings, directory, policiesByMember, records] = await Promise.all([
		settingsRequest,
		directoryRequest,
		policiesRequest,
		(async () => {
			const areAnchored = requests.every((request) => request.anchor);
			const timeZone = areAnchored ? '' : requesterZoneOf(await settingsRequest, await directoryRequest);
			const coveredDays = coveredDaysOf(requests, timeZone, requestNow);
			const firstDay = coveredDays[0];
			const lastDay = coveredDays[coveredDays.length - 1];
			const isCovered = summaryRecords && firstDay >= summaryRecords.from && lastDay <= summaryRecords.to;
			const [attendance, leave, holidays] = await Promise.all([
				isCovered ? summaryRecords.attendance : scopedPerson ? everyAttendanceOf({personHints:[scopedPerson.personID], from:shiftedDay(firstDay, -1), to:lastDay}) : attendanceBetween(shiftedDay(firstDay, -1), lastDay),
				isCovered ? summaryRecords.leave : scopedPerson ? leaveOf({personHints:[scopedPerson.personID], status:'approved', from:firstDay, to:lastDay}) : approvedLeaveBetween(firstDay, lastDay),
				attendanceHolidayDates(firstDay, lastDay)
			]);
			return { coveredDays, attendance, leave, holidays };
		})()
	]);
	const { coveredDays, attendance, leave, holidays } = records;
	const members = directory.people.map(workStatusMemberOf);
	const memberTimeZones = Object.fromEntries(
		directory.people.map((person) => [person.personID, timeZoneOfPerson(person, settings.timeZone)])
	);
	const me = members.find((member) => member.id === directory.requesterID);
	const timeZone = requesterZoneOf(settings, directory);

	return {
		timeZone,
		members,
		me,
		memberTimeZones,
		attendance: attendance.attendance.map((event) => ({
			id: event.eventID,
			member_id: event.personID,
			kind: event.kind,
			occurred_at: event.occurredAt,
			location: event.location
		})),
		leave: leave.leave.map((taken) => ({
			member_id: taken.personID,
			days: taken.days,
			starts_at: taken.startsAt,
			ends_at: taken.endsAt,
			status: taken.status
		})),
		policiesByMember,
		holidays,
		coveredDays,
		now: requestNow
	};
}

function requesterZoneOf(settings: RecordCompanySettings, directory: RecordDirectory): string {
	return timeZoneOfPerson(directory.people.find((person) => person.personID === directory.requesterID), settings.timeZone);
}
