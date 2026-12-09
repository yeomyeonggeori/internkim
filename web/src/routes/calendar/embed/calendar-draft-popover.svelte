<script lang="ts">
	import AlignLeftIcon from '@lucide/svelte/icons/align-left';
	import BellIcon from '@lucide/svelte/icons/bell';
	import CalendarIcon from '@lucide/svelte/icons/calendar';
	import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
	import ClockIcon from '@lucide/svelte/icons/clock';
	import MapPinIcon from '@lucide/svelte/icons/map-pin';
	import UsersIcon from '@lucide/svelte/icons/users';
	import { CalendarDate, getLocalTimeZone, type DateValue } from '@internationalized/date';
	import type { DateRange } from 'bits-ui';
	import DatePicker from '$lib/components/date-picker.svelte';
	import EditorSheetLayout, { mobileBottomSheetClass } from '$lib/components/editor-sheet-layout.svelte';
	import { Button } from '$lib/components/ui/button';
	import { RangeCalendar } from '$lib/components/ui/range-calendar';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import * as Popover from '$lib/components/ui/popover';
	import * as Select from '$lib/components/ui/select';
	import * as Sheet from '$lib/components/ui/sheet';
	import { Switch } from '$lib/components/ui/switch';
	import { Textarea } from '$lib/components/ui/textarea';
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
	let desktopTitleInput = $state<HTMLInputElement | null>(null);
	let mobileTitleInput = $state<HTMLInputElement | null>(null);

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

{#if isMobile.current}
	<Sheet.Root open onOpenChange={(isOpen) => !isOpen && dismissMobileSheet()}>
		<Sheet.Content
			side="bottom"
			showCloseButton={false}
			onOpenAutoFocus={(event) => {
				event.preventDefault();
				if (popover.mode !== 'edit') mobileTitleInput?.focus();
			}}
			aria-label={dialogLabel}
			class={`calendar-draft-popover ${mobileBottomSheetClass}`}
		>
			<EditorSheetLayout
				title={dialogLabel}
				useSheetTitle
				showHandle
				closeLabel={text.cancel}
				onClose={cancelPopover}
				submitLabel={text.complete}
				submitDisabled={!canSavePopover}
				onSubmit={savePopover}
				leadingFooter={popover.mode === 'edit' ? deleteAction : undefined}
				bodyClass="space-y-4"
			>
				<label class="grid gap-1.5 text-xs font-medium text-muted-foreground">
					{text.title}
					<Input
						bind:ref={mobileTitleInput}
						value={popover.title}
						aria-label={text.title}
						placeholder={text.titlePlaceholder}
						autocomplete="off"
						class="h-10 text-base font-medium"
						oninput={(event) => updatePopover({ title: event.currentTarget.value })}
						onkeydown={saveOnEnter}
					/>
				</label>

				<div class="space-y-3 border-t border-border/50 pt-4">
					<div class="flex items-center justify-between gap-3">
						<Label for="draft-all-day" class="text-xs font-medium text-muted-foreground">{text.allDay}</Label>
						<Switch
							id="draft-all-day"
							checked={popover.allDay}
							onCheckedChange={(allDay) => updatePopover(draftPopoverAllDayChanges(popover, allDay))}
						/>
					</div>

					{#if popover.allDay}
						<Popover.Root bind:open={isRangePickerOpen} onOpenChange={openDateRangePicker}>
							<Popover.Trigger>
								{#snippet child({ props })}
									<Button
										{...props}
										variant="outline"
										aria-label={text.startDate}
										class="h-10 w-full justify-between gap-2 px-3 text-base font-normal"
									>
										<span class="truncate">{dateRangeLabel}</span>
										<ChevronDownIcon class="size-4 shrink-0 opacity-50" />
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
					{:else}
						<div class="space-y-2.5">
							<div class="grid gap-1.5">
								<span class="text-xs font-medium text-muted-foreground">{text.startDate}</span>
								<div class="flex items-center gap-2">
									<DatePicker
										value={popover.dateKey}
										onValueChange={(startDateKey) => changeStart({ startDateKey })}
										aria-label={text.startDate}
										class="h-10 min-w-0 flex-1 px-2.5 text-base"
									/>
									<Input
										type="time"
										aria-label={text.startTime}
										class="h-10 w-[7.75rem] shrink-0 appearance-none px-2.5 text-base tabular-nums [&::-webkit-calendar-picker-indicator]:hidden"
										value={popover.startTime}
										onchange={(event) => changeStart({ startTime: event.currentTarget.value })}
									/>
								</div>
							</div>

							<div class="grid gap-1.5">
								<span class="text-xs font-medium text-muted-foreground">{text.endDate}</span>
								<div class="flex items-center gap-2">
									<DatePicker
										value={popover.endDateKey}
										onValueChange={(endDateKey) => updatePopover({ endDateKey })}
										aria-label={text.endDate}
										class="h-10 min-w-0 flex-1 px-2.5 text-base"
									/>
									<Input
										type="time"
										aria-label={text.endTime}
										class="h-10 w-[7.75rem] shrink-0 appearance-none px-2.5 text-base tabular-nums [&::-webkit-calendar-picker-indicator]:hidden"
										value={popover.endTime}
										onchange={(event) => updatePopover({ endTime: event.currentTarget.value })}
									/>
								</div>
							</div>
						</div>
					{/if}
				</div>

				<div class="space-y-3 border-t border-border/50 pt-4">
					<label class="grid gap-1.5 text-xs font-medium text-muted-foreground">
						{text.location}
						<Input
							aria-label={text.location}
							placeholder={text.location}
							autocomplete="off"
							class="h-10"
							value={popover.location}
							oninput={(event) => updatePopover({ location: event.currentTarget.value })}
						/>
					</label>

					<label class="grid gap-1.5 text-xs font-medium text-muted-foreground">
						{text.description}
						<Textarea
							rows={2}
							aria-label={text.description}
							placeholder={text.description}
							class="max-h-36 min-h-[72px]! resize-none"
							value={popover.description}
							oninput={(event) => updatePopover({ description: event.currentTarget.value })}
						/>
					</label>

					<div class="grid gap-1.5">
						<span class="text-xs font-medium text-muted-foreground">{text.participants}</span>
						<CalendarParticipantSelector
							participants={popover.participants}
							candidates={participantCandidates}
							label={text.participants}
							placeholder={text.participantsPlaceholder}
							emptyText={text.participantsEmpty}
							summaryTemplate={text.participantsSummary}
							class="h-10 px-2.5 text-base"
							onChange={(participants) => updatePopover({ participants })}
						/>
					</div>

					<div class="flex min-h-9 items-center justify-between gap-2 pt-0.5">
						<Label for="draft-reminder" class="text-xs font-medium text-muted-foreground">{text.reminder}</Label>
						<div class="flex items-center gap-2">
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
						<label class="grid gap-1.5 text-xs font-medium text-muted-foreground">
							{text.calendar}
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
						</label>
					{/if}
				</div>
			</EditorSheetLayout>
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
					<Popover.Root bind:open={isRangePickerOpen} onOpenChange={openDateRangePicker}>
						<Popover.Trigger>
							{#snippet child({ props })}
								<Button
									{...props}
									variant="outline"
									aria-label={text.startDate}
									class="h-9 w-full justify-between px-2.5 text-sm font-normal"
								>
									<span class="truncate">{dateRangeLabel}</span>
									<ChevronDownIcon class="size-3.5 shrink-0 opacity-50" />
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
					<div class="space-y-1.5">
						<div class="flex items-center gap-1.5">
							<span class="text-muted-foreground w-12 shrink-0 text-xs">{text.startDate}</span>
							<DatePicker
								value={popover.dateKey}
								onValueChange={(startDateKey) => changeStart({ startDateKey })}
								aria-label={text.startDate}
								class="h-9 min-w-0 flex-1 px-2 text-sm"
							/>
							<Input
								type="time"
								aria-label={text.startTime}
								class="h-9 w-[6.75rem] shrink-0 appearance-none px-2 text-sm tabular-nums [&::-webkit-calendar-picker-indicator]:hidden"
								value={popover.startTime}
								onchange={(event) => changeStart({ startTime: event.currentTarget.value })}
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
						<div class="flex items-center gap-2">
							{#if popover.reminderMinutesBefore !== null}
								<Select.Root
									type="single"
									value={String(popover.reminderMinutesBefore)}
									onValueChange={(chosen) => updatePopover({ reminderMinutesBefore: Number(chosen) })}
								>
									<Select.Trigger size="sm" aria-label={text.reminder} class="h-7">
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
{/if}
