import {
	saveSupabaseAttendanceLeavePolicy,
	supabaseAttendanceLeavePolicy
} from '$lib/attendance/supabase-leave-policy-settings';
import {
	answeredWorkPolicy,
	saveSupabaseAttendanceWorkPolicy,
	workPolicyResponse
} from '$lib/attendance/supabase-work-policy-settings';
import type {
	AttendanceLeavePolicy,
	AttendanceWorkPolicyResponse,
	AttendanceWorkPolicyRevision
} from './admin-types';

export type AttendanceWorkPolicyInUse = Pick<AttendanceWorkPolicyResponse, 'policy' | 'currentMonth'>;

export async function fetchAttendanceWorkPolicy(): Promise<AttendanceWorkPolicyInUse> {
	return workPolicyResponse(await answeredWorkPolicy(), []);
}

export function updateAttendanceWorkPolicy(
	revision: AttendanceWorkPolicyRevision
): Promise<AttendanceWorkPolicyInUse> {
	return saveSupabaseAttendanceWorkPolicy(revision);
}

export function fetchAttendanceLeavePolicy(): Promise<AttendanceLeavePolicy> {
	return supabaseAttendanceLeavePolicy();
}

export function updateAttendanceLeavePolicy(
	policy: AttendanceLeavePolicy
): Promise<AttendanceLeavePolicy> {
	return saveSupabaseAttendanceLeavePolicy(policy);
}
