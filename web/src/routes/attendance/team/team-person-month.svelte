<script lang="ts">
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import NoticeStrip from '$lib/components/notice-strip.svelte';
	import { userFacingFailure } from '$lib/user-facing-failure';
	import { displayPersonName } from '$lib/person-name.svelte';
	import PersonWorkStandard from './person-work-standard.svelte';
	import { ToolRefused } from '$lib/public-api-call';
	import { onDestroy, untrack } from 'svelte';
	import { companyDateOf } from '$lib/company-time';
	import { myAttendanceToday } from '$lib/attendance/my-attendance-today.svelte';
	import { supabaseAttendancePersonSummary } from '$lib/attendance/supabase-attendance';
	import type { AttendanceTeamPage } from '$lib/attendance/team-page';
	import { AttendanceState, setAttendanceState, type AttendanceMember, type AttendanceSummary } from '../attendance-context.svelte';
	import { createAttendanceServerClock } from '../shared/attendance-server-clock';
	import { getAttendanceTeamState } from './attendance-team-state.svelte';
	import { rememberedPersonMonths, type PersonMonth } from './remembered-person-months';
	import AttendancePending from '../attendance-pending.svelte';
	import TeamStatusGrid from './team-status-grid.svelte';
	import { WorkStatusState, setWorkStatusState } from '../work-status/work-status-state.svelte';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { attendanceText } from '../text';

	let { member }: { member: AttendanceTeamPage['members'][number] } = $props();
	const teamState = getAttendanceTeamState();
	const text = createPageText(attendanceText);
	const recordState = new AttendanceState(text.loadFailed, '', async () => {
		await Promise.all([teamState.refresh(), myAttendanceToday.refresh()]);
	});
	setAttendanceState(recordState);
	const standardState = new WorkStatusState(text.workStatus.loadFailed);
	setWorkStatusState(standardState);
	recordState.load = async () => { await load(); };
	let month = $state('');
	let summary = $state<AttendanceSummary | null>(null);
	let error = $state('');
	let loading = $state(false);
	let disposed = false;
	let sequence = 0;
	let seenRevision = teamState.revision;
	const person = $derived<AttendanceMember>({ memberID: member.memberID, email: member.email, displayName: member.name });
	const shownSummary = $derived(summary ?? (error ? null : monthWithoutRecords(myAttendanceToday.summary)));
	const expectedLocationName = $derived(isWorkingInShownMonth(myAttendanceToday.summary) ? member.location : null);

	function monthWithoutRecords(requester: AttendanceSummary | null): AttendanceSummary | null {
		if (!requester || !month) return null;
		return { ...requester, readScope: 'person', month, members: [person], events: [], absences: [] };
	}

	function isWorkingInShownMonth(requester: AttendanceSummary | null): boolean {
		return requester !== null && member.status === 'working' && month === currentMonthOf(requester);
	}

	function currentMonthOf(requester: AttendanceSummary): string {
		return companyDateOf(new Date(requester.serverTime ?? Date.now()), requester.timeZone).slice(0, 7);
	}

	function scopeOf(requester: AttendanceSummary | null): string {
		if (!requester) return '';
		return [requester.currentMemberID, requester.currentUserEmail, requester.isAdmin, requester.teamViewVisibleToAll].join('|');
	}

	function show(personMonth: PersonMonth | undefined): void {
		summary = personMonth?.summary ?? null;
		recordState.summary = personMonth?.summary ?? null;
		recordState.serverClock = personMonth?.serverClock ?? null;
		if (personMonth) recordState.selectedMonth = personMonth.summary.month;
	}

	async function load(nextMonth = month): Promise<void> {
		const requester = myAttendanceToday.summary;
		if (disposed || !requester || !nextMonth) return;
		const request = ++sequence;
		const requesterScope = scopeOf(requester);
		const isOutdated = () => disposed || request !== sequence || requesterScope !== scopeOf(myAttendanceToday.summary);
		const memoryKey = JSON.stringify([requesterScope, member.memberID, nextMonth]);
		month = nextMonth;
		if (summary?.month !== nextMonth) show(rememberedPersonMonths.get(memoryKey));
		loading = true;
		error = '';
		try {
			const answer = await supabaseAttendancePersonSummary(nextMonth, person, requester);
			if (isOutdated()) return;
			const personMonth = { summary: answer, serverClock: createAttendanceServerClock(answer.serverTime, performance.now()) };
			rememberedPersonMonths.set(memoryKey, personMonth);
			show(personMonth);
		} catch (reason) {
			if (isOutdated()) return;
			if (reason instanceof ToolRefused && [401, 403].includes(reason.status)) {
				rememberedPersonMonths.delete(memoryKey);
				show(undefined);
			}
			error = userFacingFailure('person attendance month failed to load', reason, { failed: text.loadFailed });
		} finally {
			if (!disposed && request === sequence) loading = false;
		}
	}

	onDestroy(() => {
		disposed = true;
		sequence += 1;
		recordState.dispose();
		standardState.dispose();
	});

	$effect(() => {
		const requester = myAttendanceToday.summary;
		if (!requester || month) return;
		untrack(() => void load(currentMonthOf(requester)));
	});

	$effect(() => {
		const revision = teamState.revision;
		if (revision === seenRevision) return;
		seenRevision = revision;
		untrack(() => void load());
	});
</script>

{#if error}
	<div class="-mx-4">
		<NoticeStrip icon={TriangleAlertIcon} title={error} action={{ run: () => load() }} />
	</div>
{/if}
{#if shownSummary}
	<div aria-busy={loading}>
		{#if !summary}<AttendancePending />{/if}
		{#if member.memberID === shownSummary.currentMemberID}{#key shownSummary.month}<PersonWorkStandard summary={shownSummary} isPending={!summary} />{/key}{/if}
		<TeamStatusGrid summary={shownSummary} isPending={!summary} {expectedLocationName} onSelectMonth={(nextMonth) => load(nextMonth)} initialMemberName={member.name} backLabel={displayPersonName(member.name)} />
	</div>
{/if}
