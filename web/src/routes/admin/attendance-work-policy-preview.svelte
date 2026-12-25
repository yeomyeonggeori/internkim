<script lang="ts">
	import { Skeleton } from '$lib/components/ui/skeleton';
	import type { Snippet } from 'svelte';
	import SettingsBlock from '../settings/settings-block.svelte';
	import type { AdminPageText, AttendanceWorkPolicyRevision } from './admin-types';
	import { attendanceMonthlyTargetMinutes } from './attendance-work-policy-model';

	type Props = {
		revision: AttendanceWorkPolicyRevision | null;
		text: AdminPageText['workSettings'];
		currentMonth: string;
		holidayDates: string[] | null | undefined;
		footer: Snippet;
	};

	let { revision, text, currentMonth, holidayDates, footer }: Props = $props();

	const dailyTarget = $derived(revision ? dailyTargetOf(revision) : '');
	const weeklyTarget = $derived(revision ? hours(revision.weeklyTargetMinutes) : '');
	const monthlyTarget = $derived(
		revision && holidayDates ? hours(attendanceMonthlyTargetMinutes(revision, currentMonth, holidayDates)) : ''
	);
	const coreTime = $derived(
		revision?.workMode === 'flexible' && revision.coreTimeEnabled ? `${revision.coreStartTime}–${revision.coreEndTime}` : ''
	);
	const nightHours = $derived(revision ? `${revision.nightStartTime}–${revision.nightEndTime}` : '');

	function hours(minutes: number): string {
		if (minutes <= 0) return text.noBaseline;
		const wholeHours = `${Math.floor(minutes / 60)}${text.hourUnit}`;
		const minutesLeft = minutes % 60;
		return minutesLeft === 0 ? wholeHours : `${wholeHours} ${minutesLeft}${text.minuteUnit}`;
	}

	function dailyTargetOf(shown: AttendanceWorkPolicyRevision): string {
		return shown.workMode === 'autonomous' ? text.noBaseline : hours(shown.dailyTargetMinutes);
	}
</script>

{#snippet figure(label: string, value: string)}
	<div class="grid flex-[1_1_7rem] gap-0.5">
		<dt class="text-[13px] leading-4.5 text-muted-foreground">{label}</dt>
		<dd class="flex min-h-6 items-center text-base leading-6 font-semibold tabular-nums">
			{#if value}{value}{:else}<Skeleton aria-hidden="true" class="h-4 w-16" />{/if}
		</dd>
	</div>
{/snippet}

<SettingsBlock title={text.preview} description={text.previewDescription} {footer}>
	<dl class="flex flex-wrap gap-x-5 gap-y-3 px-4 py-3.5 break-keep">
		{@render figure(text.dailyTarget, dailyTarget)}
		{@render figure(text.weeklyTargetPreview, weeklyTarget)}
		{#if holidayDates !== null}{@render figure(text.monthlyTarget, monthlyTarget)}{/if}
		{#if coreTime}{@render figure(text.coreTime, coreTime)}{/if}
		{@render figure(text.nightHours, nightHours)}
	</dl>
</SettingsBlock>
