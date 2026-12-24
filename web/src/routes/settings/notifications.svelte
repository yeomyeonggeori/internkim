<script lang="ts">
	import { Button } from '$lib/components/ui/button';
	import * as Select from '$lib/components/ui/select';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { Switch } from '$lib/components/ui/switch';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import type { NotificationCategory } from '$lib/notifications/categories';
	import { hasNativePush } from '$lib/notifications/native-device';
	import { whenThePersonReturns } from '$lib/notifications/permission-return';
	import { onMount } from 'svelte';
	import NotificationBlockedDialog from './notification-blocked-dialog.svelte';
	import {
		hasReach,
		NotificationChoices,
		reachOptions,
		type ReachCategory,
		type ReachOption
	} from './notification-choices.svelte';
	import { NotificationReach } from './notification-reach.svelte';
	import PendingControl from './pending-control.svelte';
	import SettingsBlock from './settings-block.svelte';
	import SettingsNote from './settings-note.svelte';
	import SettingsRow from './settings-row.svelte';
	import { companySettingsText } from './text';

	let { isAdmin = false }: { isAdmin?: boolean } = $props();

	const text = createPageText(companySettingsText);
	const fieldID = $props.id();
	const reach = new NotificationReach(text);
	const choices = new NotificationChoices(text);

	const categoryLabels: Record<NotificationCategory, string> = $derived({
		message: text.notifyMessage,
		task: text.notifyTask,
		attendance: text.notifyAttendance,
		leave: text.notifyLeave,
		calendar: text.notifyCalendar,
		mail: text.notifyMail
	});

	const reachDescriptions: Record<ReachCategory, string> = $derived({
		attendance: text.notifyAttendanceDescription,
		task: text.notifyTaskDescription
	});

	const reachLabels: Record<ReachOption, string> = $derived({
		everyone: text.notifyReachEveryone,
		teamAndSupervisors: text.notifyReachTeamAndSupervisors,
		team: text.notifyReachTeam,
		involved: text.notifyReachInvolved,
		off: text.notifyReachOff
	});

	const shownChoices = $derived(choices.shownTo(isAdmin));
	const isReached = $derived(!reach.isLoading && !reach.hasFailed && reach.current === 'on');
	const areChoicesDisabled = $derived(!isReached || !choices.settings);
	const isDimmed = $derived(!reach.isLoading && !choices.isLoading && reach.current !== 'on');

	function reachLabelOf(category: ReachCategory, isOn: boolean): string {
		const chosen = choices.reachOf(category, isOn);
		return chosen ? reachLabels[chosen] : '';
	}

	onMount(() => {
		void reach.load();
		void choices.load();
		return () => {
			reach.dispose();
			choices.dispose();
		};
	});

	$effect(() => {
		if (reach.current !== 'blocked') return;
		return whenThePersonReturns(() => void reach.claimAfterReturning());
	});
</script>

<SettingsBlock title={text.notifyThisDevice}>
	{#if reach.current === 'unsupported'}
		<SettingsNote>{text.notifyUnsupported}</SettingsNote>
	{:else if reach.current === 'unconfigured'}
		<SettingsNote>{text.notifyUnconfigured}</SettingsNote>
	{:else}
		<SettingsRow
			title={text.notifyStart}
			labelFor="{fieldID}-this-device"
			description={reach.hasFailed ? text.notifyLoadFailed : text.notifyThisDeviceDescription}
		>
			{#snippet control()}
				{#if reach.isLoading}
					<p role="status" aria-busy="true" aria-label={text.notifications} class="sr-only"></p>
					<Skeleton aria-hidden="true" class="h-[18.4px] w-8 rounded-full" />
				{:else}
					<Switch
						id="{fieldID}-this-device"
						bind:checked={() => reach.current === 'on', () => void reach.switchOver()}
						disabled={reach.isSwitching || reach.hasFailed}
					/>
				{/if}
			{/snippet}
		</SettingsRow>
		{#if reach.current === 'blocked'}
			<SettingsNote>{hasNativePush() ? text.notifyBlockedOnDevice : text.notifyBlocked}</SettingsNote>
		{:else if reach.current === 'on'}
			<SettingsRow title={text.notifyTestRow} description={text.notifyTestDescription}>
				{#snippet control()}
					<Button variant="outline" aria-label={text.notifyTest} onclick={() => reach.sendTest()} disabled={reach.isTesting}>
						{text.notifyTestSend}
					</Button>
				{/snippet}
			</SettingsRow>
		{/if}
	{/if}
</SettingsBlock>

<SettingsBlock title={text.notifyChoices} description={text.notifyChoicesDescription} {isDimmed}>
	{#each shownChoices as choice (choice.category)}
		{@const category = choice.category}
		<SettingsRow
			title={categoryLabels[category]}
			labelFor="{fieldID}-{category}"
			description={hasReach(category) ? reachDescriptions[category] : ''}
		>
			{#snippet control()}
				{#if hasReach(category)}
					<PendingControl isPending={choices.isLoading}>
						<Select.Root
							type="single"
							value={choices.reachOf(category, choice.isOn)}
							onValueChange={(chosen) => choices.chooseReach(category, chosen)}
							disabled={areChoicesDisabled}
						>
							<Select.Trigger id="{fieldID}-{category}" class="w-37">{reachLabelOf(category, choice.isOn)}</Select.Trigger>
							<Select.Content><Select.Group>
								{#each reachOptions[category] as option (option)}
									<Select.Item value={option} label={reachLabels[option]} />
								{/each}
							</Select.Group></Select.Content>
						</Select.Root>
					</PendingControl>
				{:else if choices.isLoading}
					<Skeleton aria-hidden="true" class="h-[18.4px] w-8 rounded-full" />
				{:else}
					<Switch
						id="{fieldID}-{category}"
						checked={choice.isOn}
						disabled={areChoicesDisabled}
						onCheckedChange={(wanted) => choices.choose(category, wanted)}
					/>
				{/if}
			{/snippet}
		</SettingsRow>
	{:else}
		<SettingsNote>{text.notifyLoadFailed}</SettingsNote>
	{/each}
</SettingsBlock>
<NotificationBlockedDialog bind:open={reach.isBlockedDialogOpen} />
