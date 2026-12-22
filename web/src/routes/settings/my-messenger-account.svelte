<script lang="ts">
	import { userFacingFailure } from '$lib/user-facing-failure';
	import { Button } from '$lib/components/ui/button';
	import * as Card from '$lib/components/ui/card';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { connectMessengerAccount, type CredentialField, type CredentialRequirement } from '$lib/messenger/messenger-account';
	import { messengerConnectionRead, messengerRequirementRead } from './settings-reads';
	import MessageSquareIcon from '@lucide/svelte/icons/message-square';
	import { onMount } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { companySettingsText } from './text';
	import { createPageText } from '$lib/i18n/page-text.svelte';

	const text = createPageText(companySettingsText);
	const fieldID = $props.id();
	const unansweredFields: CredentialField[] = [{ name: 'unanswered', label: '', isSecret: true }];

	let requirement = $state<CredentialRequirement | null>(messengerRequirementRead.value ?? null);
	let answers = $state<Record<string, string>>(emptyAnswersOf(messengerRequirementRead.value ?? null));
	let connectedAs = $state('');
	let hasConnected = $state(messengerConnectionRead.value ?? false);
	let isConnectionPending = $state(messengerConnectionRead.value === undefined);
	let isRequirementPending = $state(messengerRequirementRead.value === undefined);
	let isConnecting = $state(false);

	const shownFields = $derived(requirement?.fields ?? (isRequirementPending ? unansweredFields : []));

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
			messengerConnectionRead.remember(true);
			answers = Object.fromEntries(Object.keys(answers).map((field) => [field, '']));
			toast.success(text.messengerConnected);
		} catch (refusal) {
			toast.error(userFacingFailure('settings my messenger account request failed', refusal, { failed: text.messengerConnectFailed }));
		} finally {
			isConnecting = false;
		}
	}
</script>

<Card.Root>
	<Card.Header>
		<Card.Title class="flex items-center gap-2">
			<MessageSquareIcon class="size-4 text-muted-foreground" />
			{text.myMessenger}
		</Card.Title>
		<Card.Description>{text.myMessengerDescription}</Card.Description>
	</Card.Header>
	<Card.Content class="grid gap-4">
		{#if !requirement && !isRequirementPending}
			<p class="text-sm text-muted-foreground">{text.messengerUnavailable}</p>
		{:else}
			{#if isConnectionPending || isRequirementPending}<p role="status" aria-busy="true" aria-label={text.messengerLoading} class="sr-only"></p>{/if}
			{#if isConnectionPending}
				<div aria-hidden="true" class="flex h-5 items-center"><Skeleton class="h-3.5 w-40" /></div>
			{:else if connectedAs}
				<p class="text-sm text-muted-foreground">
					{text.messengerConnectedAs.replace('{name}', connectedAs)}
				</p>
			{:else if hasConnected}
				<p class="text-sm text-muted-foreground">{text.messengerAlreadyConnected}</p>
			{/if}
			{#each shownFields as field (field.name)}
				<div class="grid gap-2">
					{#if isRequirementPending && !requirement}<Skeleton aria-hidden="true" class="h-3.5 w-32" />
					{:else}<Label for="{field.name}-{fieldID}">{field.label}</Label>{/if}
					<Input
						id="{field.name}-{fieldID}"
						type={field.isSecret ? 'password' : 'text'}
						bind:value={answers[field.name]}
						autocomplete={field.isSecret ? 'current-password' : 'username'}
						disabled={!requirement}
					/>
				</div>
			{/each}
			<div>
				<Button onclick={connect} disabled={!requirement || isConnectionPending || isConnecting}>
					{#if isConnectionPending}
						<Skeleton aria-hidden="true" class="h-3.5 w-12" />
						<span class="sr-only">{text.messengerConnect}</span>
					{:else}
						{hasConnected ? text.messengerReconnect : text.messengerConnect}
					{/if}
				</Button>
			</div>
		{/if}
	</Card.Content>
</Card.Root>
