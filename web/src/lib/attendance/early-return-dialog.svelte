<script lang="ts">
	import * as AlertDialog from '$lib/components/ui/alert-dialog';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import LoaderIcon from '@lucide/svelte/icons/loader-circle';
	import { attendanceText } from '../../routes/attendance/text';
	import { myAttendanceToday } from './my-attendance-today.svelte';

	const text = createPageText(attendanceText);
	const activeLeave = $derived(myAttendanceToday.activeLeave);
	const pending = $derived(myAttendanceToday.pendingEarlyReturn);
	const isOpen = $derived(Boolean(pending && activeLeave));

	function setOpen(next: boolean) {
		if (next) return;
		myAttendanceToday.cancelPendingEarlyReturn();
	}

	async function confirm() {
		await myAttendanceToday.confirmEarlyReturn().catch(() => undefined);
	}
</script>

<AlertDialog.Root bind:open={() => isOpen, setOpen}>
	<AlertDialog.Content>
		{#if activeLeave}
			<AlertDialog.Header>
				<AlertDialog.Title>{text.earlyReturnConfirmTitle}</AlertDialog.Title>
				<AlertDialog.Description>
					{text.earlyReturnConfirmDescriptionTemplate.replace('{endTime}', activeLeave.endTime)}
				</AlertDialog.Description>
			</AlertDialog.Header>
			<AlertDialog.Footer>
				<AlertDialog.Cancel disabled={myAttendanceToday.isSubmitting}>{text.cancel}</AlertDialog.Cancel>
				<AlertDialog.Action onclick={confirm} disabled={myAttendanceToday.isSubmitting}>
					{#if myAttendanceToday.isSubmitting}<LoaderIcon class="size-4 animate-spin" />{/if}
					{text.earlyReturnConfirmAction}
				</AlertDialog.Action>
			</AlertDialog.Footer>
		{/if}
	</AlertDialog.Content>
</AlertDialog.Root>
