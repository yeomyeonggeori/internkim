<script lang="ts">
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { localDateKey } from '$lib/local-day';
	import FilterCombobox from '$lib/components/filter-combobox.svelte';
	import PersonAvatar from '$lib/components/person-avatar.svelte';
	import TooltipIconButton from '$lib/components/tooltip-icon-button.svelte';
	import { Button } from '$lib/components/ui/button';
	import * as ButtonGroup from '$lib/components/ui/button-group';
	import { IsMobile } from '$lib/hooks/is-mobile.svelte';
	import * as Popover from '$lib/components/ui/popover';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { ViewType } from '../calendar-view-type';
	import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
	import EllipsisIcon from '@lucide/svelte/icons/ellipsis';
	import ChevronLeftIcon from '@lucide/svelte/icons/chevron-left';
	import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
	import SettingsIcon from '@lucide/svelte/icons/settings';
	import UsersIcon from '@lucide/svelte/icons/users';
	import * as DropdownMenu from '$lib/components/ui/dropdown-menu/index.js';
	import { Input } from '$lib/components/ui/input';
	import { tick } from 'svelte';
	import { calendarText } from '../text';
	import CalendarToolbarDatePicker from './calendar-toolbar-date-picker.svelte';
	import CalendarViewSwitcher from './calendar-view-switcher.svelte';

	type CalendarToolbarProps = {
		currentMonthTitle: string;
		toolbarDate: Date;
		toolbarView: ViewType;
		localeCode: string;
		changeCalendarView: (viewType: ViewType) => void;
		goToPrevious: () => void;
		goToToday: () => void;
		goToNext: () => void;
		navigateToDateKey: (dateKey: string) => void;
		openSettings: () => void;
		participantOptions: CalendarParticipantFilterOption[];
		participantFilterKey: string;
		selectParticipantFilter: (participantKey: string) => void;
	};

	type CalendarParticipantFilterOption = {
		value: string;
		label: string;
		email: string;
	};

	let {
		currentMonthTitle,
		toolbarDate,
		toolbarView,
		localeCode,
		changeCalendarView,
		goToPrevious,
		goToToday,
		goToNext,
		navigateToDateKey,
		openSettings,
		participantOptions,
		participantFilterKey,
		selectParticipantFilter
	}: CalendarToolbarProps = $props();

	const text = createPageText(calendarText);
	const isMobile = new IsMobile();
	const stepLabels = $derived(navigationLabels(toolbarView));
	const selectedParticipant = $derived(
		participantFilterKey ? participantOptions.find((option) => option.value === participantFilterKey) : undefined
	);
	let isDatePickerOpen = $state(false);
	let isMoreOpen = $state(false);

	function navigationLabels(viewType: ViewType): { previous: string; next: string } {
		if (viewType === ViewType.DAY) return { previous: text.previousDay, next: text.nextDay };
		if (viewType === ViewType.WEEK) return { previous: text.previousWeek, next: text.nextWeek };
		return { previous: text.previousMonth, next: text.nextMonth };
	}

	const shownParticipantLimit = 50;
	let participantQuery = $state('');
	const chosenParticipantOption = $derived(participantOptions.find((option) => option.value === participantFilterKey) ?? participantOptions[0]);
	const shownParticipantOptions = $derived(matchingParticipantOptions(participantQuery).slice(0, shownParticipantLimit));

	function matchingParticipantOptions(query: string): CalendarParticipantFilterOption[] {
		const needle = query.trim().toLocaleLowerCase();
		if (!needle) return participantOptions;
		return participantOptions.filter((option) => `${option.label} ${option.email}`.toLocaleLowerCase().includes(needle));
	}

	function chooseParticipantFromMore(participantKey: string): void {
		isMoreOpen = false;
		participantQuery = '';
		selectParticipantFilter(participantKey);
	}

	function selectViewFromMore(viewType: ViewType): void {
		isMoreOpen = false;
		changeCalendarView(viewType);
	}

	async function openMoreSettings(): Promise<void> {
		isMoreOpen = false;
		await tick();
		openSettings();
	}

	function selectPickerDate(date: Date): void {
		isDatePickerOpen = false;
		navigateToDateKey(localDateKey(date));
	}
</script>

{#snippet participantFilter()}
		<FilterCombobox
			value={participantFilterKey}
			options={participantOptions}
			label={text.filterParticipant}
			searchPlaceholder={text.draftPopover.participantsPlaceholder}
			onSelect={selectParticipantFilter}
			class="h-8 w-44 max-sm:w-full"
		>
			{#snippet selectedContent(option)}
				<PersonAvatar
					name={option.label}
					email={option.email}
					seed={option.value}
					class="size-5 shrink-0"
				/>
				<span class="truncate">{option.label}</span>
			{/snippet}
			{#snippet optionContent(option)}
				{#if option.value}
					<PersonAvatar
						name={option.label}
						email={option.email}
						seed={option.value}
						class="size-6"
					/>
				{/if}
				<span class="truncate">{option.label}</span>
			{/snippet}
		</FilterCombobox>
{/snippet}
{#snippet viewMenu()}
	<DropdownMenu.Root bind:open={isMoreOpen}>
		<DropdownMenu.Trigger>
			{#snippet child({ props })}
				<Button {...props} variant="outline" size="icon-sm" aria-label={text.moreTools}>
					<EllipsisIcon />
				</Button>
			{/snippet}
		</DropdownMenu.Trigger>
		<DropdownMenu.Content align="end" class="min-w-56">
			<DropdownMenu.Label>{text.calendarView}</DropdownMenu.Label>
			<div class="px-4 pb-2">
				<CalendarViewSwitcher {toolbarView} changeCalendarView={selectViewFromMore} class="w-full" listClass="h-10 w-full" />
			</div>
			<DropdownMenu.Separator />
			<DropdownMenu.Sub>
				<DropdownMenu.SubTrigger>
					{#if chosenParticipantOption.value}
						<PersonAvatar name={chosenParticipantOption.label} email={chosenParticipantOption.email} seed={chosenParticipantOption.value} class="size-5 shrink-0" />
					{:else}
						<UsersIcon />
					{/if}
					<span class="flex-1">{text.draftPopover.participants}</span>
					<span class="text-muted-foreground max-w-[45%] truncate">{chosenParticipantOption.label}</span>
				</DropdownMenu.SubTrigger>
				<DropdownMenu.SubContent>
					<div class="px-4 py-2">
						<Input
							bind:value={participantQuery}
							type="search"
							placeholder={text.draftPopover.participantsPlaceholder}
							class="h-10"
							onkeydown={(event) => event.stopPropagation()}
						/>
					</div>
					<DropdownMenu.RadioGroup value={participantFilterKey} onValueChange={chooseParticipantFromMore}>
						{#each shownParticipantOptions as option (option.value)}
							<DropdownMenu.RadioItem value={option.value}>
								{#if option.value}
									<PersonAvatar name={option.label} email={option.email} seed={option.value} class="size-7 shrink-0" />
								{:else}
									<span class="bg-muted flex size-7 shrink-0 items-center justify-center rounded-full"><UsersIcon class="size-4" /></span>
								{/if}
								<span class="min-w-0 flex-1 truncate">{option.label}</span>
							</DropdownMenu.RadioItem>
						{/each}
					</DropdownMenu.RadioGroup>
				</DropdownMenu.SubContent>
			</DropdownMenu.Sub>
			<DropdownMenu.Item onclick={() => void openMoreSettings()}>
				<SettingsIcon />
				{text.settings}
			</DropdownMenu.Item>
		</DropdownMenu.Content>
	</DropdownMenu.Root>
{/snippet}
<header class="calendar-toolbar bg-background border-border/50 sticky top-0 z-20 flex min-h-14 flex-wrap items-center gap-2 border-b py-2 pr-4 pl-6 max-sm:flex-nowrap max-sm:gap-1 max-sm:py-1 max-sm:pr-3 max-sm:pl-3">
	<Popover.Root bind:open={isDatePickerOpen}>
		<Popover.Trigger>
			{#snippet child({ props })}
				<Button {...props} variant="ghost" class="calendar-toolbar-title -ml-2 gap-1.5 px-2 text-[22px] leading-none font-extrabold tabular-nums max-sm:ml-0 max-sm:min-w-0 max-sm:shrink max-sm:justify-start max-sm:px-0 max-sm:text-lg">
					{#if currentMonthTitle}
						<span class="truncate max-[359px]:text-base">{currentMonthTitle}</span>
					{:else}
						<Skeleton class="h-6 w-32" />
					{/if}
					<ChevronDownIcon class="text-muted-foreground size-4 max-[359px]:hidden" />
				</Button>
			{/snippet}
		</Popover.Trigger>
		<Popover.Content align="start" class="w-64" onOpenAutoFocus={(event) => event.preventDefault()}>
			<CalendarToolbarDatePicker selectedDate={toolbarDate} {localeCode} {text} selectDate={selectPickerDate} />
		</Popover.Content>
	</Popover.Root>

	<div class="ml-auto flex flex-wrap items-center justify-end gap-2 max-sm:flex-nowrap max-sm:gap-1">
		<div class="max-sm:hidden">{@render participantFilter()}</div>
		<CalendarViewSwitcher {toolbarView} {changeCalendarView} class="max-sm:hidden" />
		{#if isMobile.current}
			<div class="flex items-center gap-2">
				<Button variant="outline" size="sm" onclick={goToToday}>{text.today}</Button>
				{@render viewMenu()}
			</div>
		{:else}
			<ButtonGroup.Root>
				<TooltipIconButton label={stepLabels.previous} variant="outline" size="icon-sm" onclick={goToPrevious}>
					<ChevronLeftIcon />
				</TooltipIconButton>
				<Button variant="outline" size="sm" onclick={goToToday}>{text.today}</Button>
				<TooltipIconButton label={stepLabels.next} variant="outline" size="icon-sm" onclick={goToNext}>
					<ChevronRightIcon />
				</TooltipIconButton>
			</ButtonGroup.Root>
		{/if}
		<TooltipIconButton label={text.settings} variant="outline" size="icon-sm" class="max-sm:hidden" onclick={openSettings}>
			<SettingsIcon />
		</TooltipIconButton>
	</div>

</header>
