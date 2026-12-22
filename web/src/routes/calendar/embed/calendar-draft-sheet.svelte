<script lang="ts">
	import AlignLeftIcon from '@lucide/svelte/icons/align-left';
	import BellIcon from '@lucide/svelte/icons/bell';
	import CalendarIcon from '@lucide/svelte/icons/calendar';
	import ClockIcon from '@lucide/svelte/icons/clock';
	import MapPinIcon from '@lucide/svelte/icons/map-pin';
	import PencilIcon from '@lucide/svelte/icons/pencil';
	import Trash2Icon from '@lucide/svelte/icons/trash-2';
	import UsersIcon from '@lucide/svelte/icons/users';
	import BottomSheet from '$lib/components/bottom-sheet.svelte';
	import DatePicker from '$lib/components/date-picker.svelte';
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import * as Select from '$lib/components/ui/select';
	import { Separator } from '$lib/components/ui/separator';
	import { Switch } from '$lib/components/ui/switch';
	import { Textarea } from '$lib/components/ui/textarea';
	import CalendarDraftDateRange from './calendar-draft-date-range.svelte';
	import type { CalendarDraftProps } from './calendar-draft-props';
	import {
		draftPopoverAllDayChanges,
		draftPopoverStartChanges,
		isDraftPopoverKeptOnDismiss,
		isDraftPopoverValid
	} from './calendar-draft-popover-state';
	import CalendarDraftReminder from './calendar-draft-reminder.svelte';
	import CalendarParticipantSelector from './calendar-participant-selector.svelte';

	let {
		open,
		popover,
		calendarOptions,
		participantCandidates,
		dialogLabel,
		localeCode,
		text,
		updatePopover,
		savePopover,
		cancelPopover,
		deletePopover
	}: CalendarDraftProps & { open: boolean } = $props();

	const rowClass = 'flex min-h-12 items-center gap-3 px-4';
	const iconClass = 'text-muted-foreground size-5 shrink-0';
	const plainFieldClass =
		'h-12 min-w-0 flex-1 rounded-none border-0 bg-transparent px-0 text-base shadow-none focus-visible:ring-0 dark:bg-transparent';
	const chipClass = 'bg-muted dark:bg-muted h-9 w-auto rounded-lg border-0 px-3 text-base shadow-none [&>svg]:hidden';
	const timeChipClass = `${chipClass} shrink-0 tabular-nums [&::-webkit-calendar-picker-indicator]:hidden`;

	let titleInput = $state<HTMLInputElement | null>(null);
	const canSave = $derived(isDraftPopoverValid(popover));
	const selectedCalendarName = $derived(calendarOptions.find((option) => option.id === popover.calendarID)?.name ?? popover.calendarID);

	function saveOnEnter(event: KeyboardEvent): void {
		if (event.key !== 'Enter' || event.isComposing || !canSave) return;
		event.preventDefault();
		savePopover();
	}

	function dismiss(): void {
		if (isDraftPopoverKeptOnDismiss(popover)) savePopover();
		else cancelPopover();
	}
</script>

<BottomSheet
	{open}
	title={dialogLabel}
	onDismiss={dismiss}
	onOpenAutoFocus={(event) => {
		event.preventDefault();
		if (popover.mode !== 'edit') titleInput?.focus();
	}}
	class="calendar-draft-popover"
>
	<div class="min-h-0 flex-1 overflow-y-auto overscroll-contain pt-1">
		<div class={rowClass}>
			<PencilIcon class={iconClass} aria-hidden="true" />
			<Input
				bind:ref={titleInput}
				value={popover.title}
				aria-label={text.title}
				placeholder={text.title}
				autocomplete="off"
				class={plainFieldClass}
				oninput={(event) => updatePopover({ title: event.currentTarget.value })}
				onkeydown={saveOnEnter}
			/>
		</div>
		<div class={rowClass}>
			<ClockIcon class={iconClass} aria-hidden="true" />
			<Label for="draft-all-day" class="flex-1 text-base font-normal">{text.allDay}</Label>
			<Switch id="draft-all-day" checked={popover.allDay} onCheckedChange={(allDay) => updatePopover(draftPopoverAllDayChanges(popover, allDay))} />
		</div>
		{#if popover.allDay}
			<div class="flex min-h-12 items-center pr-4 pl-12">
				<CalendarDraftDateRange
					startDateKey={popover.dateKey}
					endDateKey={popover.endDateKey}
					label={text.startDate}
					{localeCode}
					class={`${chipClass} max-w-full`}
					onChange={updatePopover}
				/>
			</div>
		{:else}
			<div class="flex min-h-12 items-center gap-2 pr-4 pl-12">
				<span class="flex-1 text-base">{text.start}</span>
				<DatePicker value={popover.dateKey} onValueChange={(startDateKey) => updatePopover(draftPopoverStartChanges(popover, { startDateKey }))} aria-label={text.startDate} class={chipClass} />
				<Input type="time" aria-label={text.startTime} class={timeChipClass} value={popover.startTime} onchange={(event) => updatePopover(draftPopoverStartChanges(popover, { startTime: event.currentTarget.value }))} />
			</div>
			<div class="flex min-h-12 items-center gap-2 pr-4 pl-12">
				<span class="flex-1 text-base">{text.end}</span>
				<DatePicker value={popover.endDateKey} onValueChange={(endDateKey) => updatePopover({ endDateKey })} aria-label={text.endDate} class={chipClass} />
				<Input type="time" aria-label={text.endTime} aria-invalid={!canSave || undefined} class={timeChipClass} value={popover.endTime} onchange={(event) => updatePopover({ endTime: event.currentTarget.value })} />
			</div>
		{/if}
		<Separator class="my-2" />

		<div class={rowClass}>
			<UsersIcon class={iconClass} aria-hidden="true" />
			<CalendarParticipantSelector
				participants={popover.participants}
				candidates={participantCandidates}
				label={text.participants}
				placeholder={text.participantsPlaceholder}
				emptyText={text.participantsEmpty}
				summaryTemplate={text.participantsSummary}
				class={plainFieldClass}
				onChange={(participants) => updatePopover({ participants })}
			/>
		</div>
		<div class={rowClass}>
			<MapPinIcon class={iconClass} aria-hidden="true" />
			<Input aria-label={text.location} placeholder={text.location} autocomplete="off" class={plainFieldClass} value={popover.location} oninput={(event) => updatePopover({ location: event.currentTarget.value })} />
		</div>
		<div class="flex items-start gap-3 px-4">
			<AlignLeftIcon class={`${iconClass} mt-3.5`} aria-hidden="true" />
			<Textarea
				rows={1}
				aria-label={text.description}
				placeholder={text.description}
				class={`${plainFieldClass} h-auto max-h-36 min-h-12 resize-none py-3`}
				value={popover.description}
				oninput={(event) => updatePopover({ description: event.currentTarget.value })}
			/>
		</div>
		<div class={rowClass}>
			<BellIcon class={iconClass} aria-hidden="true" />
			<Label for="draft-reminder" class="flex-1 text-base font-normal">{text.reminder}</Label>
			<CalendarDraftReminder
				id="draft-reminder"
				minutesBefore={popover.reminderMinutesBefore}
				label={text.reminder}
				leadText={text.reminderLead}
				{localeCode}
				class="bg-muted dark:bg-muted h-9 rounded-lg border-0 px-3 text-base shadow-none"
				onChange={(reminderMinutesBefore) => updatePopover({ reminderMinutesBefore })}
			/>
		</div>
		{#if calendarOptions.length > 1}
			<div class={rowClass}>
				<CalendarIcon class={iconClass} aria-hidden="true" />
				<Select.Root type="single" value={popover.calendarID} onValueChange={(calendarID) => updatePopover({ calendarID })}>
					<Select.Trigger aria-label={text.calendar} class={plainFieldClass}>{selectedCalendarName}</Select.Trigger>
					<Select.Content>
						<Select.Group>
							{#each calendarOptions as option (option.id)}
								<Select.Item value={option.id} label={option.name}>{option.name}</Select.Item>
							{/each}
						</Select.Group>
					</Select.Content>
				</Select.Root>
			</div>
		{/if}
		{#if popover.mode === 'edit'}
			<Separator class="my-2" />
			<button type="button" class="text-destructive hover:bg-accent active:bg-accent focus-visible:bg-accent flex min-h-12 w-full items-center gap-3 px-4 text-base outline-none" onclick={deletePopover}>
				<Trash2Icon class="size-5 shrink-0" aria-hidden="true" />
				{text.delete}
			</button>
		{/if}
	</div>
	<div class="grid grid-cols-2 gap-2 px-4 pt-3 pb-[max(0.75rem,var(--app-viewport-safe-bottom,var(--app-safe-bottom)))]">
		<Button type="button" variant="outline" class="h-11 rounded-xl text-base" onclick={cancelPopover}>{text.cancel}</Button>
		<Button type="button" class="h-11 rounded-xl text-base" disabled={!canSave} onclick={savePopover}>{text.complete}</Button>
	</div>
</BottomSheet>
