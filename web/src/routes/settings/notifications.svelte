<script lang="ts">
	import { userFacingFailure } from '$lib/user-facing-failure';
	import { Button } from '$lib/components/ui/button';
	import * as Card from '$lib/components/ui/card';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { Switch } from '$lib/components/ui/switch';
	import * as Select from '$lib/components/ui/select';
	import { Label } from '$lib/components/ui/label';
	import {
		attendanceReaches,
		isAttendanceReach,
		isTaskReach,
		notificationCategories,
		taskReaches,
		type NotificationCategory,
		type TaskReach
	} from '$lib/notifications/categories';
	import {
		chooseAttendanceReach,
		chooseNotificationCategory,
		chooseTaskReach,
		type NotificationChoice,
		type NotificationSettings
	} from '$lib/notifications/settings';
	import {
		reachability,
		startBeingReached,
		stopBeingReached,
		type Reachability
	} from '$lib/notifications/subscribe';
	import { reachAfterReturning, whenThePersonReturns } from '$lib/notifications/permission-return';
	import { hasNativePush } from '$lib/notifications/native-device';
	import { sendTestNotification } from '$lib/notifications/self-test';
	import BellIcon from '@lucide/svelte/icons/bell';
	import SendIcon from '@lucide/svelte/icons/send';
	import { onMount } from 'svelte';
	import { toast } from 'svelte-sonner';
	import NotificationBlockedDialog from './notification-blocked-dialog.svelte';
	import PendingControl from './pending-control.svelte';
	import { notificationReachabilityRead, notificationSettingsRead } from './settings-reads';
	import { companySettingsText } from './text';
	import { createPageText } from '$lib/i18n/page-text.svelte';

	let { isAdmin = false }: { isAdmin?: boolean } = $props();

	const text = createPageText(companySettingsText);
	const fieldID = $props.id();
	const toldOnlyToAdministrators: NotificationCategory = 'leave';

	let reach = $state<Reachability>(notificationReachabilityRead.value ?? 'off');
	let settings = $state<NotificationSettings | undefined>(notificationSettingsRead.value);
	let isLoadingReachability = $state(notificationReachabilityRead.value === undefined);
	let isLoadingSettings = $state(notificationSettingsRead.value === undefined);
	let reachabilityFailed = $state(false);
	let isDisposed = false;
	let isSwitching = $state(false);
	let isTesting = $state(false);
	let isBlockedDialogOpen = $state(false);

	const categoryLabels: Record<NotificationCategory, string> = $derived({
		message: text.notifyMessage,
		task: text.notifyTask,
		attendance: text.notifyAttendance,
		leave: text.notifyLeave,
		calendar: text.notifyCalendar,
		mail: text.notifyMail
	});

	const reachOff = 'off';

	type ReachCategory = 'attendance' | 'task';
	type ReachOption = TaskReach | typeof reachOff;

	const reachLabels: Record<ReachOption, string> = $derived({
		everyone: text.notifyReachEveryone,
		teamAndSupervisors: text.notifyReachTeamAndSupervisors,
		team: text.notifyReachTeam,
		involved: text.notifyReachInvolved,
		off: text.notifyReachOff
	});

	const reachOptions: Record<ReachCategory, readonly ReachOption[]> = {
		attendance: [...attendanceReaches, reachOff],
		task: [...taskReaches, reachOff]
	};

	function reachRank(category: NotificationCategory): number {
		if (category === 'attendance') return 0;
		return category === 'task' ? 1 : 2;
	}

	function hasReach(category: NotificationCategory): category is ReachCategory {
		return category === 'attendance' || category === 'task';
	}

	const unansweredChoices = $derived<NotificationChoice[]>(
		notificationCategories.map((category) => ({
			category,
			isOn: false,
			isChoosable: isAdmin || category !== toldOnlyToAdministrators
		}))
	);

	const areChoicesDisabled = $derived(isLoadingReachability || reachabilityFailed || reach !== 'on' || !settings);

	const shownCategories = $derived(
		(settings?.categories ?? (isLoadingSettings ? unansweredChoices : []))
			.filter((choice) => choice.isChoosable)
			.toSorted((left, right) => reachRank(left.category) - reachRank(right.category))
	);

	async function loadReachability() {
		const shown = reach;
		try {
			const next = await notificationReachabilityRead.read();
			if (!isDisposed && !isSwitching && reach === shown) reach = next;
		} catch {
			if (!isDisposed) {
				reachabilityFailed = true;
				toast.error(text.notifyLoadFailed);
			}
		} finally {
			if (!isDisposed) isLoadingReachability = false;
		}
	}

	async function loadSettings() {
		const shown = settings;
		try {
			const next = await notificationSettingsRead.read();
			if (!isDisposed && settings === shown) settings = next;
		} catch {
			if (!isDisposed) toast.error(text.notifyLoadFailed);
		} finally {
			if (!isDisposed) isLoadingSettings = false;
		}
	}

	onMount(() => {
		void loadReachability();
		void loadSettings();
		return () => { isDisposed = true; };
	});

	$effect(() => {
		if (reach !== 'blocked') return;
		return whenThePersonReturns(() => void claimAfterReturning());
	});

	async function claimAfterReturning() {
		try {
			const next = await reachAfterReturning();
			if (isDisposed || next !== 'on') return;
			reach = next;
			notificationReachabilityRead.remember(reach);
			isBlockedDialogOpen = false;
		} catch {
			if (!isDisposed) toast.error(text.notifyFailed);
		}
	}

	async function switchReach() {
		isSwitching = true;
		try {
			if (reach === 'blocked' && (await reachability()) === 'blocked') {
				isBlockedDialogOpen = true;
				return;
			}
			reach = reach === 'on' ? await stopBeingReached() : await startBeingReached();
			notificationReachabilityRead.remember(reach);
		} catch (error) {
			toast.error(userFacingFailure('settings notifications request failed', error, { failed: text.notifyFailed }));
		} finally {
			isSwitching = false;
		}
	}

	async function sendTest() {
		isTesting = true;
		try {
			const { reached } = await sendTestNotification(text.notifyTestTitle, text.notifyTestBody);
			if (reached === 0) toast.error(text.notifyTestNoDevice);
			else toast.success(text.notifyTestSent);
		} catch (error) {
			toast.error(userFacingFailure('settings notifications request failed', error, { failed: text.notifyTestFailed }));
		} finally {
			isTesting = false;
		}
	}

	async function choose(category: NotificationCategory, wanted: boolean) {
		if (!settings) return;
		const previous = settings;
		settings = {
			...previous,
			categories: previous.categories.map((choice) =>
				choice.category === category ? { ...choice, isOn: wanted } : choice
			)
		};
		try {
			settings = await chooseNotificationCategory(category, wanted);
			notificationSettingsRead.remember(settings);
		} catch {
			settings = previous;
			toast.error(text.notifyFailed);
		}
	}

	function reachChosen(category: ReachCategory, isOn: boolean): ReachOption | undefined {
		if (!settings) return undefined;
		if (!isOn) return reachOff;
		return category === 'attendance' ? settings.attendanceReach : settings.taskReach;
	}

	function reachLabelOf(category: ReachCategory, isOn: boolean): string {
		const chosen = reachChosen(category, isOn);
		return chosen ? reachLabels[chosen] : '';
	}

	function withReach(held: NotificationSettings, category: ReachCategory, chosen: string): NotificationSettings | undefined {
		if (category === 'attendance' && isAttendanceReach(chosen)) return { ...held, attendanceReach: chosen };
		if (category === 'task' && isTaskReach(chosen)) return { ...held, taskReach: chosen };
		return undefined;
	}

	function saveReach(category: ReachCategory, chosen: NotificationSettings): Promise<NotificationSettings> {
		return category === 'attendance' ? chooseAttendanceReach(chosen.attendanceReach) : chooseTaskReach(chosen.taskReach);
	}

	async function chooseReach(category: ReachCategory, chosen: string) {
		if (chosen === reachOff) return choose(category, false);
		if (!settings) return;
		const previous = settings;
		const narrowed = withReach(previous, category, chosen);
		if (!narrowed) return;
		settings = {
			...narrowed,
			categories: previous.categories.map((choice) =>
				choice.category === category ? { ...choice, isOn: true } : choice
			)
		};
		try {
			settings = await saveReach(category, narrowed);
			notificationSettingsRead.remember(settings);
		} catch {
			settings = previous;
			toast.error(text.notifyFailed);
		}
	}
</script>

<Card.Root>
	<Card.Header>
		<Card.Title>{text.notifications}</Card.Title>
		<Card.Description>{text.notificationsDescription}</Card.Description>
	</Card.Header>
	<Card.Content class="grid gap-4">
		{#if reach === 'unsupported'}
			<p class="text-sm text-muted-foreground">{text.notifyUnsupported}</p>
		{:else if reach === 'unconfigured'}
			<p class="text-sm text-muted-foreground">{text.notifyUnconfigured}</p>
		{:else if !reachabilityFailed}
			<Button class="w-full gap-2" onclick={switchReach} disabled={isLoadingReachability || isSwitching}>
				<BellIcon class="size-4" />
				{#if isLoadingReachability}
					<Skeleton aria-hidden="true" class="h-3.5 w-28" />
					<span class="sr-only">{text.notifications}</span>
				{:else}
					{reach === 'on' ? text.notifyStop : text.notifyStart}
				{/if}
			</Button>
			{#if reach === 'on'}
				<Button variant="outline" class="w-full gap-2" onclick={sendTest} disabled={isTesting}>
					<SendIcon class="size-4" />
					{text.notifyTest}
				</Button>
			{/if}
			{#if reach === 'blocked'}
				<p class="text-sm text-muted-foreground">
					{hasNativePush() ? text.notifyBlockedOnDevice : text.notifyBlocked}
				</p>
			{/if}
		{/if}
		{#if isLoadingSettings}<p role="status" aria-busy="true" aria-label={text.notifications} class="sr-only"></p>{/if}
		<div class="grid gap-3" class:opacity-50={!isLoadingReachability && !isLoadingSettings && reach !== 'on'}>
			{#each shownCategories as choice (choice.category)}
				<div class="flex items-center justify-between gap-4">
					<Label for="{fieldID}-{choice.category}" class="text-sm font-normal">
						{categoryLabels[choice.category]}
					</Label>
					<div class="flex items-center gap-2">
						{#if hasReach(choice.category)}
							{@const category = choice.category}
							<PendingControl isPending={isLoadingSettings}>
								<Select.Root
									type="single"
									value={reachChosen(category, choice.isOn)}
									onValueChange={(chosen) => chooseReach(category, chosen)}
									disabled={areChoicesDisabled}
								>
									<Select.Trigger id="{fieldID}-{choice.category}" class="w-44">
										{reachLabelOf(category, choice.isOn)}
									</Select.Trigger>
									<Select.Content><Select.Group>
										{#each reachOptions[category] as option (option)}
											<Select.Item value={option} label={reachLabels[option]} />
										{/each}
									</Select.Group></Select.Content>
								</Select.Root>
							</PendingControl>
						{:else if isLoadingSettings}
							<Skeleton aria-hidden="true" class="h-[18.4px] w-8 rounded-full" />
						{:else}
							<Switch
								id="{fieldID}-{choice.category}"
								checked={choice.isOn}
								disabled={areChoicesDisabled}
								onCheckedChange={(wanted) => choose(choice.category, wanted)}
							/>
						{/if}
					</div>
				</div>
			{/each}
		</div>
	</Card.Content>
</Card.Root>
<NotificationBlockedDialog bind:open={isBlockedDialogOpen} />
