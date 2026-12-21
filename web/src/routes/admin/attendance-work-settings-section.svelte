<script lang="ts">
	import { onMount } from 'svelte';
	import PageNotice from '$lib/components/page-notice.svelte';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { IsMobile } from '$lib/hooks/is-mobile.svelte';
	import { Button } from '$lib/components/ui/button';
	import * as Card from '$lib/components/ui/card';
	import { userFacingFailure } from '$lib/user-facing-failure';
	import { companyHolidayDatesInMonth } from '$lib/attendance/company-holiday-dates';
	import { attendanceWorkPolicyRead, companyHolidaysRead } from '../settings/settings-reads';
	import { updateAttendanceWorkPolicy, type AttendanceWorkPolicyInUse } from './attendance-settings-api';
	import type {
		AdminPageText,
		AttendanceWorkMode,
		AttendanceWorkPolicy,
		AttendanceWorkPolicyRevision
	} from './admin-types';
	import AttendanceWorkModeSelector from './attendance-work-mode-selector.svelte';
	import {
		currentAttendanceWorkPolicyRevision,
		sameAttendanceWorkPolicyRevision,
		setAttendanceWorkMode
	} from './attendance-work-policy-model';
	import AttendanceWorkPolicyForm from './attendance-work-policy-form.svelte';
	import AttendanceWorkPolicyPreview from './attendance-work-policy-preview.svelte';
	import CompanyHolidaySettings from './company-holiday-settings.svelte';

	type Props = {
		adminBaseURL: string;
		text: AdminPageText;
	};

	let { adminBaseURL, text }: Props = $props();
	const isMobile = new IsMobile();
	const remembered = attendanceWorkPolicyRead.value;
	let policy = $state<AttendanceWorkPolicy | null>(remembered?.policy ?? null);
	let draft = $state<AttendanceWorkPolicyRevision | null>(
		remembered ? currentAttendanceWorkPolicyRevision(remembered.policy) : null
	);
	let message = $state('');
	let loadError = $state('');
	let isFresh = $state(false);
	let isSaving = $state(false);
	let currentMonth = $state(remembered?.currentMonth ?? '');
	let haveHolidaysFailed = $state(false);
	const holidayDates = $derived.by(() => {
		const answered = companyHolidaysRead.value;
		if (answered && currentMonth) return companyHolidayDatesInMonth(answered.holidays, currentMonth);
		return haveHolidaysFailed ? null : undefined;
	});
	const isLocked = $derived(!isFresh || isSaving);
	const hasChanges = $derived(
		Boolean(
			draft && policy && !sameAttendanceWorkPolicyRevision(draft, currentAttendanceWorkPolicyRevision(policy))
		)
	);

	onMount(() => {
		void loadPolicy();
		void companyHolidaysRead.read().catch(() => (haveHolidaysFailed = true));
	});

	async function loadPolicy(): Promise<void> {
		try {
			show(await attendanceWorkPolicyRead.read());
			isFresh = true;
		} catch (error) {
			loadError = userFacingFailure('admin attendance work settings section request failed', error, { failed: text.workSettings.loadError });
		}
	}

	function show(response: AttendanceWorkPolicyInUse): void {
		policy = response.policy;
		currentMonth = response.currentMonth;
		draft = currentAttendanceWorkPolicyRevision(response.policy);
	}

	function changeWorkMode(mode: AttendanceWorkMode): void {
		if (draft) draft = setAttendanceWorkMode(draft, mode);
	}

	function validationMessage(): string {
		if (!draft) return text.workSettings.invalidTarget;
		if (draft.workMode !== 'autonomous' && draft.workingWeekdays.length === 0) {
			return text.workSettings.invalidWeekdays;
		}
		if (
			draft.workMode !== 'autonomous' &&
			(draft.dailyTargetMinutes <= 0 ||
				draft.weeklyTargetMinutes !== draft.dailyTargetMinutes * draft.workingWeekdays.length)
		) {
			return text.workSettings.invalidTarget;
		}
		return '';
	}

	async function savePolicy(): Promise<void> {
		if (!draft) return;
		const invalidMessage = validationMessage();
		if (invalidMessage) {
			message = invalidMessage;
			return;
		}
		isSaving = true;
		message = '';
		try {
			const response = await updateAttendanceWorkPolicy(draft);
			attendanceWorkPolicyRead.remember(response);
			show(response);
			message = text.workSettings.saveSuccess;
		} catch (error) {
			message = userFacingFailure('admin attendance work settings section request failed', error, { failed: text.workSettings.saveError });
		} finally {
			isSaving = false;
		}
	}
</script>

{#snippet saveButton(buttonClass: string)}
	<Button class={buttonClass} disabled={!hasChanges || isSaving} onclick={() => void savePolicy()}>
		{text.workSettings.save}
	</Button>
{/snippet}

<div class="@container space-y-5" data-testid="attendance-work-settings">
	<div>
		<h2 class="text-lg font-semibold max-sm:sr-only">{text.workSettings.title}</h2>
		<p class="mt-1 text-sm text-muted-foreground max-sm:mt-0">{text.workSettings.description}</p>
	</div>

	{#if loadError}<PageNotice icon={TriangleAlertIcon} title={loadError} />{/if}

	{#if draft || !loadError}
		<div class="grid min-w-0 gap-5 @5xl:grid-cols-[minmax(0,1fr)_20rem]">
			<div class="space-y-5">
				<Card.Root>
					<Card.Header>
						<Card.Title>{text.workSettings.workMode}</Card.Title>
						<Card.Description>{text.workSettings.workModeDescription}</Card.Description>
						{#if !isMobile.current}
							<Card.Action>
								{@render saveButton('')}
							</Card.Action>
						{/if}
					</Card.Header>
					<Card.Content>
						<AttendanceWorkModeSelector
							value={draft?.workMode}
							{text}
							disabled={isLocked}
							onChange={changeWorkMode}
						/>
					</Card.Content>
					{#if isMobile.current}
						<Card.Footer>
							{@render saveButton('w-full')}
						</Card.Footer>
					{/if}
				</Card.Root>
				<Card.Root>
					<Card.Header>
						{#if draft}
							<Card.Title>{text.workSettings[draft.workMode]}</Card.Title>
							<Card.Description>{text.workSettings[`${draft.workMode}Description`]}</Card.Description>
						{:else}
							<div class="flex h-5.5 items-center"><Skeleton class="h-4 w-32" /></div>
							<div class="flex h-5 items-center"><Skeleton class="h-3.5 w-64 max-w-full" /></div>
						{/if}
					</Card.Header>
					<Card.Content>
						<AttendanceWorkPolicyForm
							revision={draft}
							{text}
							disabled={isLocked}
							onChange={(revision) => (draft = revision)}
						/>
					</Card.Content>
				</Card.Root>
			</div>
			<AttendanceWorkPolicyPreview revision={draft} {text} {currentMonth} {holidayDates} />
		</div>
	{/if}

	{#if message}
		<p
			class="text-sm"
			class:text-destructive={message !== text.workSettings.saveSuccess}
			class:text-emerald-700={message === text.workSettings.saveSuccess}
			role="status"
		>
			{message}
		</p>
	{/if}

	<CompanyHolidaySettings {adminBaseURL} {text} />
</div>
