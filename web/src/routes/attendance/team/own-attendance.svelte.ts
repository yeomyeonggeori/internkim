import { myAttendanceToday } from '$lib/attendance/my-attendance-today.svelte';
import { appNavigation } from '$lib/components/app-navigation.svelte';

export type MemberStatusKind = 'working' | 'done' | 'away' | 'needs_checkout' | 'not_started';

export type MemberStatusText = { working: string; finished: string; onLeave: string; teamNotStarted: string };

export function memberStatusName(status: string, text: MemberStatusText): string {
	if (status === 'working' || status === 'needs_checkout') return text.working;
	if (status === 'done') return text.finished;
	if (status === 'away') return text.onLeave;
	return text.teamNotStarted;
}

class OwnAttendance {
	isPending = $derived(!myAttendanceToday.summary);
	email = $derived(myAttendanceToday.summary?.currentUserEmail ?? appNavigation.userEmail);
	name = $derived(appNavigation.displayUserName);
	statusKind = $derived<MemberStatusKind>(
		myAttendanceToday.activeLeave ? 'away' : myAttendanceToday.status === 'working' ? 'working' : myAttendanceToday.status === 'finished' ? 'done' : 'not_started'
	);
	location = $derived(myAttendanceToday.day.activeSegment?.locationName ?? null);
}

export const ownAttendance = new OwnAttendance();
