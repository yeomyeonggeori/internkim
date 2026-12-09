<script lang="ts">
	import AlignLeftIcon from '@lucide/svelte/icons/align-left';
	import BellIcon from '@lucide/svelte/icons/bell';
	import CalendarIcon from '@lucide/svelte/icons/calendar';
	import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
	import MapPinIcon from '@lucide/svelte/icons/map-pin';
	import UsersIcon from '@lucide/svelte/icons/users';
	import { CalendarDate, getLocalTimeZone, type DateValue } from '@internationalized/date';
	import type { DateRange } from 'bits-ui';
	import DatePicker from '$lib/components/date-picker.svelte';
	import { Button } from '$lib/components/ui/button';
	import { RangeCalendar } from '$lib/components/ui/range-calendar';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import * as Popover from '$lib/components/ui/popover';
	import * as Select from '$lib/components/ui/select';
	import * as Sheet from '$lib/components/ui/sheet';
	import { Switch } from '$lib/components/ui/switch';
	import { IsMobile } from '$lib/hooks/is-mobile.svelte';
	import { calendarDateTimeRangeChangesForStart } from './calendar-date-time-range';
	import {
		draftPopoverAllDayChanges,
		isDraftPopoverKeptOnDismiss,
		isDraftPopoverValid,
		type DraftPopoverState
	} from './calendar-draft-popover-state';
	import type { DraftPopoverText } from './calendar-draft-popover-text';
	import CalendarParticipantSelector from './calendar-participant-selector.svelte';
	import type { CalendarParticipant } from './calendar-participants';
	import {
		defaultEventReminderLead,
		eventReminderLeadLabel,
		eventReminderLeads
	} from '$lib/calendar/event-reminder-lead';

	type CalendarOption = {
		id: string;
		name: string;
	};

	type Props = {
		popover: DraftPopoverState;
		calendarOptions: CalendarOption[];
		participantCandidates: CalendarParticipant[];
		dialogLabel: string;
		localeCode: string;
		text: DraftPopoverText;
		updatePopover: (changes: Partial<DraftPopoverState>) => void;
		savePopover: () => void;
		cancelPopover: () => void;
		deletePopover: () => void;
	};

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
	}: Props = $props();

	const isMobile = new IsMobile();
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
	const reminderLeadName = (minutesBeforeStart: number) =>
		eventReminderLeadLabel(minutesBeforeStart, localeCode, text.reminderLead);
	const selectedCalendarName = $derived(
		calendarOptions.find((option) => option.id === popover.calendarID)?.name ?? popover.calendarID
	);

	function changeStart(changes: { startDateKey?: string; startTime?: string }): void {
		const range = calendarDateTimeRangeChangesForStart(
			{
				startDateKey: popover.dateKey,
				endDateKey: popover.endDateKey,
				startTime: popover.startTime,
				endTime: popover.endTime,
				allDay: popover.allDay
			},
			changes
		);
		updatePopover({
			dateKey: range.startDateKey,
			endDateKey: range.endDateKey,
			startTime: range.startTime,
			endTime: range.endTime
		});
	}

	let isRangePickerOpen = $state(false);

	const startCalendarDate = $derived(calendarDateFromDateKey(popover.dateKey));
	const endCalendarDate = $derived(calendarDateFromDateKey(popover.endDateKey));
	let pickedDateRange = $state<DateRange>({ start: undefined, end: undefined });
	const dateRangeLabel = $derived(
		popover.dateKey === popover.endDateKey
			? formatDateKey(popover.dateKey)
			: `${formatDateKey(popover.dateKey)} – ${formatDateKey(popover.endDateKey)}`
	);

	function calendarDateFromDateKey(value: string): CalendarDate | undefined {
		const [year, month, day] = value.split('-').map(Number);
		if (!year || !month || !day) return undefined;
		return new CalendarDate(year, month, day);
	}

	function dateKeyFromCalendarDate(value: DateValue): string {
		return `${value.year}-${String(value.month).padStart(2, '0')}-${String(value.day).padStart(2, '0')}`;
	}

	function formatDateKey(value: string): string {
		const calendarDate = calendarDateFromDateKey(value);
		if (!calendarDate) return value;
		return calendarDate.toDate(getLocalTimeZone()).toLocaleDateString(localeCode, {
			year: 'numeric',
			month: 'long',
			day: 'numeric'
		});
	}

	function openDateRangePicker(isOpen: boolean): void {
		if (!isOpen) return;
		pickedDateRange = { start: startCalendarDate, end: endCalendarDate };
	}

	function changeDateRange(range: DateRange | undefined): void {
		if (!range?.start) return;
		const startKey = dateKeyFromCalendarDate(range.start);
		updatePopover({
			dateKey: startKey,
			endDateKey: range.end ? dateKeyFromCalendarDate(range.end) : startKey
		});
		if (range.end) isRangePickerOpen = false;
	}

	function saveOnEnter(event: KeyboardEvent): void {
		if (event.key !== 'Enter' || event.isComposing || !canSavePopover) return;
		event.preventDefault();
		savePopover();
	}

	function dismissMobileSheet(): void {
		if (isDraftPopoverKeptOnDismiss(popover)) savePopover();
		else cancelPopover();
	}
</script>

{#if isMobile.current}
	<Sheet.Root open onOpenChange={(isOpen) => !isOpen && dismissMobileSheet()}>
		<Sheet.Content
			side="bottom"
			showCloseButton={false}
			onOpenAutoFocus={(event) => {
				if (popover.mode === 'edit') event.preventDefault();
			}}
			aria-label={dialogLabel}
			class="calendar-draft-popover max-h-[min(88dvh,calc(var(--app-viewport-height,100dvh)-var(--app-safe-top)-1.5rem))] gap-0 rounded-t-2xl border-t border-border/60 bg-background p-0"
		>
			<div class="flex justify-center pt-2 pb-0.5" aria-hidden="true">
				<span class="bg-muted-foreground/25 h-1 w-9 rounded-full"></span>
			</div>
			<header class="border-border/50 grid grid-cols-[1fr_auto_1fr] items-center border-b px-3 py-2">
				<Button
					type="button"
					variant="ghost"
					size="sm"
					class="text-muted-foreground h-9 justify-self-start px-2.5 text-sm font-normal"
					onclick={cancelPopover}
				>
					{text.cancel}
				</Button>
				<Sheet.Title class="text-center text-sm font-semibold">{dialogLabel}</Sheet.Title>
				<Button
					type="button"
					size="sm"
					class="h-9 justify-self-end px-3.5 text-sm font-medium"
					disabled={!canSavePopover}
					onclick={savePopover}
				>
					{text.complete}
				</Button>
			</header>

			<div class="flex-1 space-y-3 overflow-y-auto overscroll-contain px-4 pt-3.5 pb-[calc(1rem+var(--app-viewport-safe-bottom,var(--app-safe-bottom)))]">
				<Input
					value={popover.title}
					aria-label={text.title}
					placeholder={text.titlePlaceholder}
					autocomplete="off"
					class="border-border/70 bg-card h-12 rounded-xl px-3.5 text-base font-semibold shadow-none"
					oninput={(event) => updatePopover({ title: event.currentTarget.value })}
					onkeydown={saveOnEnter}
				/>

				<div class="border-border/70 bg-card divide-border/50 divide-y overflow-hidden rounded-xl border">
					<div class="flex min-h-11 items-center justify-between gap-3 px-3.5 py-2">
						<Label for="draft-all-day" class="text-sm font-normal">{text.allDay}</Label>
						<Switch
							id="draft-all-day"
							checked={popover.allDay}
							onCheckedChange={(allDay) => updatePopover(draftPopoverAllDayChanges(popover, allDay))}
						/>
					</div>

					{#if popover.allDay}
						<div class="flex min-h-12 items-center gap-2.5 px-3.5 py-2">
							<CalendarIcon class="text-muted-foreground size-4 shrink-0" aria-hidden="true" />
							<Popover.Root bind:open={isRangePickerOpen} onOpenChange={openDateRangePicker}>
								<Popover.Trigger>
									{#snippet child({ props })}
										<Button
											{...props}
											variant="ghost"
											aria-label={text.startDate}
											class="bg-muted/60 hover:bg-muted h-9 min-w-0 flex-1 justify-between gap-2 rounded-lg px-2.5 text-[13px] font-normal"
										>
											<span class="truncate">{dateRangeLabel}</span>
											<ChevronDownIcon class="size-3.5 shrink-0 opacity-50" />
										</Button>
									{/snippet}
								</Popover.Trigger>
								<Popover.Content class="w-auto overflow-hidden p-0" align="end">
									<RangeCalendar
										bind:value={pickedDateRange}
										onValueChange={changeDateRange}
										captionLayout="dropdown"
									/>
								</Popover.Content>
							</Popover.Root>
						</div>
					{:else}
						<div class="flex min-h-12 items-center gap-1.5 px-3 py-2">
							<span class="text-muted-foreground w-12 shrink-0 text-xs">{text.startDate}</span>
							<DatePicker
								value={popover.dateKey}
								onValueChange={(startDateKey) => changeStart({ startDateKey })}
								aria-label={text.startDate}
								class="bg-muted/60 hover:bg-muted h-9 min-w-0 flex-1 rounded-lg border-0 px-2 text-[13px] shadow-none"
							/>
							<Input
								type="time"
								aria-label={text.startTime}
								class="bg-muted/60 h-9 w-[6.25rem] shrink-0 appearance-none rounded-lg border-0 px-2 text-[13px] tabular-nums shadow-none [&::-webkit-calendar-picker-indicator]:hidden"
								value={popover.startTime}
								onchange={(event) => changeStart({ startTime: event.currentTarget.value })}
							/>
						</div>

						<div class="flex min-h-12 items-center gap-1.5 px-3 py-2">
							<span class="text-muted-foreground w-12 shrink-0 text-xs">{text.endDate}</span>
							<DatePicker
								value={popover.endDateKey}
								onValueChange={(endDateKey) => updatePopover({ endDateKey })}
								aria-label={text.endDate}
								class="bg-muted/60 hover:bg-muted h-9 min-w-0 flex-1 rounded-lg border-0 px-2 text-[13px] shadow-none"
							/>
							<Input
								type="time"
								aria-label={text.endTime}
								class="bg-muted/60 h-9 w-[6.25rem] shrink-0 appearance-none rounded-lg border-0 px-2 text-[13px] tabular-nums shadow-none [&::-webkit-calendar-picker-indicator]:hidden"
								value={popover.endTime}
								onchange={(event) => updatePopover({ endTime: event.currentTarget.value })}
							/>
						</div>
					{/if}
				</div>

				<div class="border-border/70 bg-card divide-border/50 divide-y overflow-hidden rounded-xl border">
					<div class="flex min-h-11 items-center gap-2.5 px-3.5">
						<MapPinIcon class="text-muted-foreground size-4 shrink-0" aria-hidden="true" />
						<Input
							aria-label={text.location}
							placeholder={text.location}
							autocomplete="off"
							class="h-11 border-0 bg-transparent px-0 text-sm shadow-none focus-visible:ring-0 dark:bg-transparent"
							value={popover.location}
							oninput={(event) => updatePopover({ location: event.currentTarget.value })}
						/>
					</div>

					<div class="flex min-h-11 items-center gap-2.5 px-3.5">
						<AlignLeftIcon class="text-muted-foreground size-4 shrink-0" aria-hidden="true" />
						<Input
							aria-label={text.description}
							placeholder={text.description}
							autocomplete="off"
							class="h-11 border-0 bg-transparent px-0 text-sm shadow-none focus-visible:ring-0 dark:bg-transparent"
							value={popover.description}
							oninput={(event) => updatePopover({ description: event.currentTarget.value })}
						/>
					</div>

					<div class="flex min-h-11 items-center gap-2.5 px-3.5">
						<UsersIcon class="text-muted-foreground size-4 shrink-0" aria-hidden="true" />
						<div class="min-w-0 flex-1">
							<CalendarParticipantSelector
								participants={popover.participants}
								candidates={participantCandidates}
								label={text.participants}
								placeholder={text.participantsPlaceholder}
								emptyText={text.participantsEmpty}
								summaryTemplate={text.participantsSummary}
								class="h-11 border-0 bg-transparent px-0 shadow-none hover:bg-transparent dark:bg-transparent dark:hover:bg-transparent"
								onChange={(participants) => updatePopover({ participants })}
							/>
						</div>
					</div>

					<div class="flex min-h-11 items-center gap-2.5 px-3.5 py-1.5">
						<BellIcon class="text-muted-foreground size-4 shrink-0" aria-hidden="true" />
						<Label for="draft-reminder" class="text-sm font-normal">{text.reminder}</Label>
						<div class="ml-auto flex items-center gap-2">
							{#if popover.reminderMinutesBefore !== null}
								<Select.Root
									type="single"
									value={String(popover.reminderMinutesBefore)}
									onValueChange={(chosen) => updatePopover({ reminderMinutesBefore: Number(chosen) })}
								>
									<Select.Trigger size="sm" aria-label={text.reminder} class="h-8">
										{reminderLeadName(popover.reminderMinutesBefore)}
									</Select.Trigger>
									<Select.Content portalProps={{ disabled: true }}><Select.Group>
										{#each eventReminderLeads as lead (lead)}
											<Select.Item value={String(lead)} label={reminderLeadName(lead)}>
												{reminderLeadName(lead)}
											</Select.Item>
										{/each}
									</Select.Group></Select.Content>
								</Select.Root>
							{/if}
							<Switch
								id="draft-reminder"
								checked={popover.reminderMinutesBefore !== null}
								onCheckedChange={(wanted) =>
									updatePopover({ reminderMinutesBefore: wanted ? defaultEventReminderLead : null })}
							/>
						</div>
					</div>

					{#if calendarOptions.length > 1}
						<div class="flex min-h-11 items-center gap-2.5 px-3.5 py-1.5">
							<CalendarIcon class="text-muted-foreground size-4 shrink-0" aria-hidden="true" />
							<Select.Root type="single" value={popover.calendarID} onValueChange={(calendarID) => updatePopover({ calendarID })}>
								<Select.Trigger size="sm" aria-label={text.calendar} class="h-9 flex-1 border-0 bg-transparent px-0 text-sm shadow-none">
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

				{#if popover.mode === 'edit'}
					<Button
						type="button"
						variant="outline"
						class="border-border/60 text-destructive hover:bg-destructive/5 hover:text-destructive h-11 w-full rounded-xl"
						onclick={deletePopover}
					>
						{text.delete}
					</Button>
				{/if}
			</div>
		</Sheet.Content>
	</Sheet.Root>
{:else}
<Popover.Root open onOpenChange={(isOpen) => !isOpen && cancelPopover()}>
	<Popover.Content
		customAnchor={anchorElement}
		side={popoverSide}
		align={popoverAlign}
		sideOffset={popoverSideOffset}
		collisionPadding={12}
		interactOutsideBehavior="ignore"
		onOpenAutoFocus={(event) => {
			if (popover.mode === 'edit') event.preventDefault();
		}}
		aria-label={dialogLabel}
		class="calendar-draft-popover max-h-[min(30rem,var(--bits-popover-content-available-height))] w-[min(20rem,calc(100vw-24px))] gap-0 overflow-y-auto p-0"
	>
		<div class="border-border/50 border-b">
			<Input
				value={popover.title}
				aria-label={text.title}
				placeholder={text.titlePlaceholder}
				autocomplete="off"
				class="h-10 rounded-none border-0 px-3 text-sm font-semibold shadow-none focus-visible:ring-0"
				oninput={(event) => updatePopover({ title: event.currentTarget.value })}
				onkeydown={saveOnEnter}
			/>
		</div>

		<div class="grid gap-1.5 p-2">
			<div class="flex items-center gap-2 px-1">
				<Label for="draft-all-day" class="text-muted-foreground font-normal">{text.allDay}</Label>
				<Switch
					id="draft-all-day"
					class="ml-auto"
					checked={popover.allDay}
					onCheckedChange={(allDay) => updatePopover(draftPopoverAllDayChanges(popover, allDay))}
				/>
			</div>

			<div class="flex items-center gap-2 px-1">
				<Label for="draft-reminder" class="text-muted-foreground font-normal">{text.reminder}</Label>
				<div class="ml-auto flex items-center gap-2">
					{#if popover.reminderMinutesBefore !== null}
						<Select.Root
							type="single"
							value={String(popover.reminderMinutesBefore)}
							onValueChange={(chosen) => updatePopover({ reminderMinutesBefore: Number(chosen) })}
						>
							<Select.Trigger size="sm" aria-label={text.reminder}>
								{reminderLeadName(popover.reminderMinutesBefore)}
							</Select.Trigger>
							<Select.Content portalProps={{ disabled: true }}><Select.Group>
								{#each eventReminderLeads as lead (lead)}
									<Select.Item value={String(lead)} label={reminderLeadName(lead)}>
										{reminderLeadName(lead)}
									</Select.Item>
								{/each}
							</Select.Group></Select.Content>
						</Select.Root>
					{/if}
					<Switch
						id="draft-reminder"
						checked={popover.reminderMinutesBefore !== null}
						onCheckedChange={(wanted) =>
							updatePopover({ reminderMinutesBefore: wanted ? defaultEventReminderLead : null })}
					/>
				</div>
			</div>

			{#if popover.allDay}
				<Popover.Root bind:open={isRangePickerOpen} onOpenChange={openDateRangePicker}>
					<Popover.Trigger>
						{#snippet child({ props })}
							<Button
								{...props}
								variant="outline"
								aria-label={text.startDate}
								class="h-8 w-full justify-between px-2 text-sm font-normal"
							>
								{dateRangeLabel}
								<ChevronDownIcon class="size-3.5 opacity-50" />
							</Button>
						{/snippet}
					</Popover.Trigger>
					<Popover.Content class="w-auto overflow-hidden p-0" align="start">
						<RangeCalendar
							bind:value={pickedDateRange}
							onValueChange={changeDateRange}
							captionLayout="dropdown"
						/>
					</Popover.Content>
				</Popover.Root>
			{:else}
				<div class="flex gap-1">
					<DatePicker
						value={popover.dateKey}
						onValueChange={(startDateKey) => changeStart({ startDateKey })}
						aria-label={text.startDate}
						class="h-8 min-w-0 flex-1 px-2 text-sm"
					/>
					<Input
						type="time"
						aria-label={text.startTime}
						class="bg-background h-8 w-24 appearance-none px-2 text-sm tabular-nums [&::-webkit-calendar-picker-indicator]:hidden"
						value={popover.startTime}
						onchange={(event) => changeStart({ startTime: event.currentTarget.value })}
					/>
				</div>

				<div class="flex gap-1">
					<DatePicker
						value={popover.endDateKey}
						onValueChange={(endDateKey) => updatePopover({ endDateKey })}
						aria-label={text.endDate}
						class="h-8 min-w-0 flex-1 px-2 text-sm"
					/>
					<Input
						type="time"
						aria-label={text.endTime}
						class="bg-background h-8 w-24 appearance-none px-2 text-sm tabular-nums [&::-webkit-calendar-picker-indicator]:hidden"
						value={popover.endTime}
						onchange={(event) => updatePopover({ endTime: event.currentTarget.value })}
					/>
				</div>
			{/if}

			<Input
				aria-label={text.location}
				placeholder={text.location}
				autocomplete="off"
				class="h-8 px-2 text-sm"
				value={popover.location}
				oninput={(event) => updatePopover({ location: event.currentTarget.value })}
			/>

			<Input
				aria-label={text.description}
				placeholder={text.description}
				autocomplete="off"
				class="h-8 px-2 text-sm"
				value={popover.description}
				oninput={(event) => updatePopover({ description: event.currentTarget.value })}
			/>

			<CalendarParticipantSelector
				participants={popover.participants}
				candidates={participantCandidates}
				label={text.participants}
				placeholder={text.participantsPlaceholder}
				emptyText={text.participantsEmpty}
				summaryTemplate={text.participantsSummary}
				onChange={(participants) => updatePopover({ participants })}
			/>

			{#if calendarOptions.length > 1}
			<div class="flex">
				<Select.Root type="single" value={popover.calendarID} onValueChange={(calendarID) => updatePopover({ calendarID })}>
					<Select.Trigger size="sm" aria-label={text.calendar} class="h-8 flex-1 text-sm">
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

		{#if popover.mode === 'edit'}
			<footer class="border-border/50 flex border-t px-2 py-1.5">
				<Button
					variant="ghost"
					size="sm"
					class="text-destructive hover:text-destructive h-7 px-2"
					onclick={deletePopover}
				>
					{text.delete}
				</Button>
			</footer>
		{/if}
	</Popover.Content>
</Popover.Root>
{/if}
