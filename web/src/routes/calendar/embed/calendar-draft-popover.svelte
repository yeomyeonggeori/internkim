<script lang="ts">
	import AlignLeftIcon from '@lucide/svelte/icons/align-left';
	import BellIcon from '@lucide/svelte/icons/bell';
	import CalendarIcon from '@lucide/svelte/icons/calendar';
	import ClockIcon from '@lucide/svelte/icons/clock';
	import MapPinIcon from '@lucide/svelte/icons/map-pin';
	import UsersIcon from '@lucide/svelte/icons/users';
	import DatePicker from '$lib/components/date-picker.svelte';
	import EditorSheetLayout from '$lib/components/editor-sheet-layout.svelte';
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import * as Popover from '$lib/components/ui/popover';
	import * as Select from '$lib/components/ui/select';
	import { Switch } from '$lib/components/ui/switch';
	import { Textarea } from '$lib/components/ui/textarea';
	import {
		draftPopoverAllDayChanges,
		draftPopoverStartChanges,
		isDraftPopoverValid
	} from './calendar-draft-popover-state';
	import CalendarDraftDateRange from './calendar-draft-date-range.svelte';
	import type { CalendarDraftProps } from './calendar-draft-props';
	import CalendarDraftReminder from './calendar-draft-reminder.svelte';
	import CalendarParticipantSelector from './calendar-participant-selector.svelte';

	let {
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
	}: CalendarDraftProps = $props();

	const anchor = $derived(popover?.anchor ?? null);
	const anchorElement = $derived({
		getBoundingClientRect: () => {
			const originElement = anchor?.originElement;
			if (originElement?.isConnected) return originElement.getBoundingClientRect();
			return new DOMRect(anchor?.clientX ?? window.innerWidth / 2, anchor?.clientY ?? window.innerHeight / 3, 1, 1);
		}
	});
	const popoverSide = $derived(anchor?.preferredSide ?? (anchor?.originElement ? 'bottom' : 'right'));
	const popoverAlign = $derived(anchor?.preferredAlign ?? (anchor?.originElement ? 'end' : 'start'));
	const popoverSideOffset = $derived(anchor?.preferredSide === 'top' ? 12 : 4);
	const canSavePopover = $derived(isDraftPopoverValid(popover));
	const selectedCalendarName = $derived(
		calendarOptions.find((option) => option.id === popover.calendarID)?.name ?? popover.calendarID
	);

	let desktopTitleInput = $state<HTMLInputElement | null>(null);

	function saveOnEnter(event: KeyboardEvent): void {
		if (event.key !== 'Enter' || event.isComposing || !canSavePopover) return;
		event.preventDefault();
		savePopover();
	}
</script>

{#snippet deleteAction()}
	{#if popover.mode === 'edit'}
		<Button
			type="button"
			variant="ghost"
			size="sm"
			class="text-destructive hover:bg-destructive/10 hover:text-destructive shrink-0"
			onclick={deletePopover}
		>
			{text.delete}
		</Button>
	{/if}
{/snippet}

<Popover.Root open onOpenChange={(isOpen) => !isOpen && cancelPopover()}>
	<Popover.Content
		customAnchor={anchorElement}
		side={popoverSide}
		align={popoverAlign}
		sideOffset={popoverSideOffset}
		collisionPadding={12}
		interactOutsideBehavior="ignore"
		onOpenAutoFocus={(event) => {
			event.preventDefault();
			if (popover.mode !== 'edit') desktopTitleInput?.focus();
		}}
		aria-label={dialogLabel}
		class="calendar-draft-popover flex max-h-[min(38rem,var(--bits-popover-content-available-height))] w-[min(25rem,calc(100vw-24px))] flex-col gap-0 overflow-hidden rounded-xl border border-border/80 bg-popover p-0 shadow-2xl"
	>
		<EditorSheetLayout
			title={dialogLabel}
			closeLabel={text.cancel}
			onClose={cancelPopover}
			submitLabel={text.complete}
			submitDisabled={!canSavePopover}
			onSubmit={savePopover}
			leadingFooter={popover.mode === 'edit' ? deleteAction : undefined}
			bodyClass="space-y-3.5 px-4 py-3.5"
		>
			<div class="space-y-2.5">
				<Input
					bind:ref={desktopTitleInput}
					value={popover.title}
					aria-label={text.title}
					placeholder={text.titlePlaceholder}
					autocomplete="off"
					class="h-10 px-3 text-[15px] font-medium"
					oninput={(event) => updatePopover({ title: event.currentTarget.value })}
					onkeydown={saveOnEnter}
				/>
			</div>

			<div class="space-y-2 border-t border-border/50 pt-3">
				<div class="flex items-center justify-between gap-2">
					<span class="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
						<ClockIcon class="size-3.5 shrink-0" aria-hidden="true" />
						<Label for="draft-all-day" class="text-xs font-medium text-muted-foreground">{text.allDay}</Label>
					</span>
					<Switch
						id="draft-all-day"
						checked={popover.allDay}
						onCheckedChange={(allDay) => updatePopover(draftPopoverAllDayChanges(popover, allDay))}
					/>
				</div>

				{#if popover.allDay}
					<CalendarDraftDateRange
						startDateKey={popover.dateKey}
						endDateKey={popover.endDateKey}
						label={text.startDate}
						{localeCode}
						class="h-9 w-full px-2.5 text-sm"
						onChange={updatePopover}
					/>
				{:else}
					<div class="space-y-1.5">
						<div class="flex items-center gap-1.5">
							<span class="text-muted-foreground w-12 shrink-0 text-xs">{text.startDate}</span>
							<DatePicker
								value={popover.dateKey}
								onValueChange={(startDateKey) => updatePopover(draftPopoverStartChanges(popover, { startDateKey }))}
								aria-label={text.startDate}
								class="h-9 min-w-0 flex-1 px-2 text-sm"
							/>
							<Input
								type="time"
								aria-label={text.startTime}
								class="h-9 w-[6.75rem] shrink-0 appearance-none px-2 text-sm tabular-nums [&::-webkit-calendar-picker-indicator]:hidden"
								value={popover.startTime}
								onchange={(event) => updatePopover(draftPopoverStartChanges(popover, { startTime: event.currentTarget.value }))}
							/>
						</div>

						<div class="flex items-center gap-1.5">
							<span class="text-muted-foreground w-12 shrink-0 text-xs">{text.endDate}</span>
							<DatePicker
								value={popover.endDateKey}
								onValueChange={(endDateKey) => updatePopover({ endDateKey })}
								aria-label={text.endDate}
								class="h-9 min-w-0 flex-1 px-2 text-sm"
							/>
							<Input
								type="time"
								aria-label={text.endTime}
								class="h-9 w-[6.75rem] shrink-0 appearance-none px-2 text-sm tabular-nums [&::-webkit-calendar-picker-indicator]:hidden"
								value={popover.endTime}
								onchange={(event) => updatePopover({ endTime: event.currentTarget.value })}
							/>
						</div>
					</div>
				{/if}
			</div>

			<div class="space-y-2 border-t border-border/50 pt-3">
				<div class="grid grid-cols-[1rem_1fr] items-center gap-2.5">
					<MapPinIcon class="text-muted-foreground size-4 shrink-0" aria-hidden="true" />
					<Input
						aria-label={text.location}
						placeholder={text.location}
						autocomplete="off"
						class="h-9 px-2.5 text-sm"
						value={popover.location}
						oninput={(event) => updatePopover({ location: event.currentTarget.value })}
					/>
				</div>

				<div class="grid grid-cols-[1rem_1fr] items-start gap-2.5">
					<AlignLeftIcon class="text-muted-foreground mt-2.5 size-4 shrink-0" aria-hidden="true" />
					<Textarea
						rows={2}
						aria-label={text.description}
						placeholder={text.description}
						class="max-h-28 min-h-[60px] resize-none px-2.5 py-2 text-sm"
						value={popover.description}
						oninput={(event) => updatePopover({ description: event.currentTarget.value })}
					/>
				</div>

				<div class="grid grid-cols-[1rem_1fr] items-center gap-2.5">
					<UsersIcon class="text-muted-foreground size-4 shrink-0" aria-hidden="true" />
					<CalendarParticipantSelector
						participants={popover.participants}
						candidates={participantCandidates}
						label={text.participants}
						placeholder={text.participantsPlaceholder}
						emptyText={text.participantsEmpty}
						summaryTemplate={text.participantsSummary}
						class="h-9 px-2.5 text-sm"
						onChange={(participants) => updatePopover({ participants })}
					/>
				</div>

				<div class="grid grid-cols-[1rem_1fr] items-center gap-2.5 pt-0.5">
					<BellIcon class="text-muted-foreground size-4 shrink-0" aria-hidden="true" />
					<div class="flex min-h-8 items-center justify-between gap-2">
						<Label for="draft-reminder" class="text-xs font-medium text-muted-foreground">{text.reminder}</Label>
						<CalendarDraftReminder
							id="draft-reminder"
							minutesBefore={popover.reminderMinutesBefore}
							label={text.reminder}
							leadText={text.reminderLead}
							{localeCode}
							class="h-7"
							onChange={(reminderMinutesBefore) => updatePopover({ reminderMinutesBefore })}
						/>
					</div>
				</div>

				{#if calendarOptions.length > 1}
					<div class="grid grid-cols-[1rem_1fr] items-center gap-2.5">
						<CalendarIcon class="text-muted-foreground size-4 shrink-0" aria-hidden="true" />
						<Select.Root type="single" value={popover.calendarID} onValueChange={(calendarID) => updatePopover({ calendarID })}>
							<Select.Trigger aria-label={text.calendar} class="h-9 w-full text-sm">
								{selectedCalendarName}
							</Select.Trigger>
							<Select.Content><Select.Group>
								{#each calendarOptions as option (option.id)}
									<Select.Item value={option.id} label={option.name}>{option.name}</Select.Item>
								{/each}
							</Select.Group></Select.Content>
						</Select.Root>
					</div>
				{/if}
			</div>
		</EditorSheetLayout>
	</Popover.Content>
</Popover.Root>
