<script lang="ts">
	import { myAttendanceToday } from '$lib/attendance/my-attendance-today.svelte';
	import { companyDateOf, companyTimeOf } from '$lib/company-time';
	import * as Card from '$lib/components/ui/card';
	import { cn } from '$lib/utils';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { onMount } from 'svelte';
	import AttendancePending from '../attendance-pending.svelte';
	import { attendanceText } from '../text';
	import OwnAttendanceStrip from './own-attendance-strip.svelte';
	import OwnClockAction from './own-clock-action.svelte';
	import { memberStatusName, ownAttendance } from './own-attendance.svelte';
	import { buildTeamRowsForDates } from './team-status-table-model';

	let { openRecord, isCompact = false }: { openRecord: () => void; isCompact?: boolean } = $props();

	const text = createPageText(attendanceText);
	const minuteMilliseconds = 60_000;
	let now = $state(new Date());

	onMount(() => {
		const timer = setInterval(() => (now = new Date()), minuteMilliseconds);
		return () => clearInterval(timer);
	});

	const ownDay = $derived.by(() => {
		const summary = myAttendanceToday.summary;
		if (!summary) return undefined;
		const date = companyDateOf(now, summary.timeZone ?? 'UTC');
		const time = companyTimeOf(now, summary.timeZone ?? 'UTC');
		return buildTeamRowsForDates([date], summary, text, date, summary, time, now).find((row) => row.email === ownAttendance.email)?.days[0];
	});
</script>

<Card.Root class={cn('shrink-0 gap-0 py-0', isCompact && 'rounded-none border-0 bg-transparent shadow-none ring-0')} data-testid="attendance-own-strip" aria-busy={ownAttendance.isPending || myAttendanceToday.isLoading}>
	{#if ownAttendance.isPending}<AttendancePending />{/if}
	<OwnAttendanceStrip
		name={ownAttendance.name}
		email={ownAttendance.email}
		status={ownAttendance.statusKind}
		statusLabel={memberStatusName(ownAttendance.statusKind, text)}
		day={ownDay}
		location={ownAttendance.location}
		{now}
		isPending={ownAttendance.isPending}
		onclick={openRecord}
		{isCompact}
	>
		{#snippet action()}<OwnClockAction />{/snippet}
	</OwnAttendanceStrip>
</Card.Root>
