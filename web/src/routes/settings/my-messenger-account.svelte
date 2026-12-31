<script lang="ts">
	import { Badge } from '$lib/components/ui/badge';
	import { Button } from '$lib/components/ui/button';
	import * as Field from '$lib/components/ui/field';
	import { Input } from '$lib/components/ui/input';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { connectMessengerAccount, type CredentialRequirement } from '$lib/messenger/messenger-account';
	import { userFacingFailure } from '$lib/user-facing-failure';
	import MessageCircleIcon from '@lucide/svelte/icons/message-circle';
	import { onMount, tick } from 'svelte';
	import { toast } from 'svelte-sonner';
	import SettingsBlock from './settings-block.svelte';
	import { messengerConnectionRead, messengerRequirementRead } from './settings-reads';
	import SettingsRow from './settings-row.svelte';
	import { companySettingsText } from './text';

	const text = createPageText(companySettingsText);
	const fieldID = $props.id();

	let requirement = $state<CredentialRequirement | null>(messengerRequirementRead.value ?? null);
	let answers = $state<Record<string, string>>(emptyAnswersOf(messengerRequirementRead.value ?? null));
	let connectedAs = $state('');
	let hasConnected = $state(messengerConnectionRead.value ?? false);
	let isConnectionPending = $state(messengerConnectionRead.value === undefined);
	let isRequirementPending = $state(messengerRequirementRead.value === undefined);
	let isConnecting = $state(false);
	let isReconnecting = $state(false);
	let answerFields = $state<HTMLElement | null>(null);

	const isPending = $derived(isConnectionPending || isRequirementPending);
	const fields = $derived(requirement?.fields ?? []);
	const connectLabel = $derived(hasConnected ? text.messengerReconnect : text.messengerConnect);
	const isReady = $derived(Boolean(requirement) && !isPending);
	const isAsking = $derived(isReady && fields.length > 0 && (!hasConnected || isReconnecting));

	onMount(() => {
		void readWhetherIAmConnected();
		void readWhatIsNeeded();
	});

	function emptyAnswersOf(needed: CredentialRequirement | null): Record<string, string> {
		return Object.fromEntries((needed?.fields ?? []).map((field) => [field.name, '']));
	}

	async function readWhetherIAmConnected() {
		try {
			hasConnected = await messengerConnectionRead.read();
		} catch {
			hasConnected = messengerConnectionRead.value ?? false;
		} finally {
			isConnectionPending = false;
		}
	}

	async function readWhatIsNeeded() {
		try {
			const needed = await messengerRequirementRead.read();
			if (isUntouched()) answers = emptyAnswersOf(needed);
			requirement = needed;
		} catch {
			requirement = null;
		} finally {
			isRequirementPending = false;
		}
	}

	function isUntouched(): boolean {
		return Object.values(answers).every((answer) => answer === '');
	}

	async function connect() {
		isConnecting = true;
		try {
			const identity = await connectMessengerAccount(answers);
			connectedAs = identity.name || identity.externalID;
			hasConnected = true;
			isReconnecting = false;
			messengerConnectionRead.remember(true);
			answers = Object.fromEntries(Object.keys(answers).map((field) => [field, '']));
			toast.success(text.messengerConnected);
		} catch (refusal) {
			toast.error(userFacingFailure('settings my messenger account request failed', refusal, { failed: text.messengerConnectFailed }));
		} finally {
			isConnecting = false;
		}
	}

	async function startConnecting() {
		if (fields.length === 0) return connect();
		isReconnecting = true;
		await tick();
		answerFields?.querySelector('input')?.focus();
	}

	function stopReconnecting() {
		answers = emptyAnswersOf(requirement);
		isReconnecting = false;
	}

	function submitAnswers(event: SubmitEvent) {
		event.preventDefault();
		void connect();
	}
</script>

{#snippet connectButton()}
	<Button variant="outline" onclick={startConnecting} disabled={isConnecting}>{connectLabel}</Button>
{/snippet}

{#snippet answerForm()}
	<form class="grid gap-3.5 py-1" onsubmit={submitAnswers}>
		<div bind:this={answerFields} class="grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-3">
			{#each fields as field (field.name)}
				<Field.Field>
					<Field.Label for="{field.name}-{fieldID}">{field.label}</Field.Label>
					<Input
						id="{field.name}-{fieldID}"
						type={field.isSecret ? 'password' : 'text'}
						bind:value={answers[field.name]}
						autocomplete={field.isSecret ? 'current-password' : 'username'}
						disabled={isConnecting}
					/>
				</Field.Field>
			{/each}
		</div>
		<div class="flex justify-end gap-2">
			{#if isReconnecting}
				<Button variant="outline" onclick={stopReconnecting} disabled={isConnecting}>{text.cancel}</Button>
			{/if}
			<Button type="submit" disabled={isConnecting}>{connectLabel}</Button>
		</div>
	</form>
{/snippet}

<SettingsBlock title={text.myMessenger} description={text.myMessengerDescription}>
	<SettingsRow
		icon={MessageCircleIcon}
		title={isPending ? text.messengerLoading : connectedAs || text.messengerAccount}
		description={requirement ? '' : text.messengerUnavailable}
		control={isReady && !isAsking ? connectButton : undefined}
		below={isAsking ? answerForm : undefined}
		{isPending}
	>
		{#snippet tags()}
			<Badge variant={hasConnected ? 'secondary' : 'outline'}>{hasConnected ? text.messengerLinked : text.messengerNotLinked}</Badge>
		{/snippet}
	</SettingsRow>
</SettingsBlock>
