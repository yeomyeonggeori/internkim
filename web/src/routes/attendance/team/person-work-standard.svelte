<script lang="ts">
	import { userFacingFailure } from '$lib/user-facing-failure';
	import { onDestroy, untrack } from 'svelte';
	import { Button } from '$lib/components/ui/button';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { attendanceText } from '../text';
	import { attendanceWorkStatusFrom } from '$lib/attendance/employee-work-status';
	import { supabaseWorkStatusInputs } from '$lib/attendance/supabase-work-status';
	import { getWorkStatusState } from '../work-status/work-status-state.svelte';
	import WorkStandardSummary from '../personal/work-standard-summary.svelte';
	import type { AttendanceSummary } from '../attendance-context.svelte';
	import type { AttendanceWorkStatusRequest } from '../attendance-api';

	let { summary, isPending }: { summary: AttendanceSummary; isPending: boolean } = $props();
	const text = createPageText(attendanceText);
	const standardState = getWorkStatusState();
	let isOpen = $state(false);
	let generation = 0;
	let answeredSummary: AttendanceSummary | undefined;

	onDestroy(() => { generation += 1; });

	$effect(() => {
		const requestedSummary = summary;
		const isShown = isOpen;
		untrack(() => {
			if (requestedSummary === answeredSummary) return;
			if (isShown) void readStandard(requestedSummary);
			else forgetStandard();
		});
	});

	function forgetStandard(): void {
		generation += 1;
		standardState.payload = null;
		standardState.monthPayload = null;
		standardState.errorMessage = '';
		standardState.isLoading = false;
	}

	async function readStandard(requestedSummary: AttendanceSummary): Promise<void> {
		const member = requestedSummary.members[0];
		if (!member?.memberID) return;
		const request = ++generation;
		standardState.isLoading = true;
		standardState.errorMessage = '';
		try {
			const asked: AttendanceWorkStatusRequest = { period: 'month', anchor: `${requestedSummary.month}-01` };
			const rows = await supabaseWorkStatusInputs([asked], undefined, {
				personID: member.memberID, name: member.displayName, email: member.email, isAdmin: requestedSummary.isAdmin
			});
			if (request !== generation) return;
			standardState.payload = attendanceWorkStatusFrom(rows, asked);
			standardState.monthPayload = standardState.payload;
			answeredSummary = requestedSummary;
		} catch (error) {
			if (request === generation) standardState.errorMessage = userFacingFailure('person work standard failed to load', error, { failed: text.workStatus.loadFailed });
		} finally {
			if (request === generation) standardState.isLoading = false;
		}
	}
</script>

<Button variant="ghost" size="sm" aria-expanded={isOpen} disabled={isPending} onclick={() => { isOpen = !isOpen; }}>{text.workStatus.standard}</Button>
{#if isOpen}<WorkStandardSummary month={summary.month} />{/if}
