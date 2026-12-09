<script lang="ts">
	import * as AlertDialog from '$lib/components/ui/alert-dialog';
	import { Input } from '$lib/components/ui/input';
	import { formatDisplayTime } from '$lib/components/time-text';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import LoaderIcon from '@lucide/svelte/icons/loader-circle';
	import { attendanceText } from '../../routes/attendance/text';
	import { myAttendanceToday } from './my-attendance-today.svelte';

	const text = createPageText(attendanceText);
	const fieldID = $props.id();
	let clockOutTime = $state('');

	const stillOpen = $derived(myAttendanceToday.clockInNobodyClosed);
	const pending = $derived(myAttendanceToday.pendingClockIn);
	const isOpen = $derived(Boolean(pending && stillOpen));
	const clockInTime = $derived(stillOpen?.localTime.slice(0, 5) ?? '');
	const isTooEarly = $derived(clockOutTime !== '' && clockOutTime <= clockInTime);
	const canSubmit = $derived(clockOutTime !== '' && !isTooEarly && !myAttendanceToday.isSubmitting);

	function dayInWords(localDate: string): string {
		const [year, month, day] = localDate.split('-').map(Number);
		return new Intl.DateTimeFormat(currentLocale.value, { month: 'long', day: 'numeric', weekday: 'short' })
			.format(new Date(year, month - 1, day));
	}

	function setOpen(next: boolean) {
		if (next) return;
		clockOutTime = '';
		myAttendanceToday.cancelPendingClockIn();
	}

	async function recordAndClockIn() {
		if (!pending || !canSubmit) return;
		await myAttendanceToday
			.closeAndClockIn(clockOutTime, pending.locationID, pending.confirmedEarlyReturn)
			.then(() => (clockOutTime = ''))
			.catch(() => undefined);
	}
</script>

<AlertDialog.Root bind:open={() => isOpen, setOpen}>
	<AlertDialog.Content>
		{#if stillOpen}
			<AlertDialog.Header>
				<AlertDialog.Title>{text.clockOutNobodyRecordedTitle}</AlertDialog.Title>
				<AlertDialog.Description>
					{text.clockOutNobodyRecordedDescriptionTemplate
						.replace('{date}', dayInWords(stillOpen.localDate))
						.replace('{time}', formatDisplayTime(clockInTime))}
				</AlertDialog.Description>
			</AlertDialog.Header>
			<form
				class="grid gap-2"
				onsubmit={(event) => {
					event.preventDefault();
					void recordAndClockIn();
				}}
			>
				<label class="text-sm font-medium" for={fieldID}>{text.clockOutNobodyRecordedLabel}</label>
				<Input
					id={fieldID}
					type="time"
					class="text-base"
					min={clockInTime}
					bind:value={clockOutTime}
					aria-invalid={isTooEarly}
					aria-describedby={isTooEarly ? `${fieldID}-hint` : undefined}
					required
				/>
				{#if isTooEarly}
					<p id="{fieldID}-hint" class="text-xs text-destructive">
						{text.clockOutNobodyRecordedTooEarlyTemplate.replace('{time}', formatDisplayTime(clockInTime))}
					</p>
				{/if}
			</form>
			<AlertDialog.Footer>
				<AlertDialog.Cancel disabled={myAttendanceToday.isSubmitting}>{text.cancel}</AlertDialog.Cancel>
				<AlertDialog.Action disabled={!canSubmit} onclick={recordAndClockIn}>
					{#if myAttendanceToday.isSubmitting}<LoaderIcon class="size-4 animate-spin" />{/if}
					{text.clockOutNobodyRecordedAction}
				</AlertDialog.Action>
			</AlertDialog.Footer>
		{/if}
	</AlertDialog.Content>
</AlertDialog.Root>
