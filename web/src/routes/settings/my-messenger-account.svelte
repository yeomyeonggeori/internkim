<script lang="ts">
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { Button } from '$lib/components/ui/button';
	import * as Card from '$lib/components/ui/card';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import { connectMessengerAccount, type CredentialRequirement } from '$lib/messenger/messenger-account';
	import { messengerConnectionRead, messengerRequirementRead } from './settings-reads';
	import MessageSquareIcon from '@lucide/svelte/icons/message-square';
	import { onMount } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { companySettingsText } from './text';
	import { createPageText } from '$lib/i18n/page-text.svelte';

	const text = createPageText(companySettingsText);
	const fieldID = $props.id();

	let requirement = $state<CredentialRequirement | null>(messengerRequirementRead.value ?? null);
	let answers = $state<Record<string, string>>(emptyAnswersOf(messengerRequirementRead.value ?? null));
	let connectedAs = $state('');
	let hasConnected = $state(messengerConnectionRead.value ?? false);
	let isLoading = $state(messengerConnectionRead.value === undefined || messengerRequirementRead.value === undefined);
	let isConnecting = $state(false);

	onMount(async () => {
		await Promise.all([readWhetherIAmConnected(), readWhatIsNeeded()]);
		isLoading = false;
	});

	function emptyAnswersOf(needed: CredentialRequirement | null): Record<string, string> {
		return Object.fromEntries((needed?.fields ?? []).map((field) => [field.name, '']));
	}

	async function readWhetherIAmConnected() {
		hasConnected = await messengerConnectionRead.read();
	}

	async function readWhatIsNeeded() {
		try {
			const needed = await messengerRequirementRead.read();
			if (isUntouched()) answers = emptyAnswersOf(needed);
			requirement = needed;
		} catch {
			requirement = null;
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
			toast.error(refusal instanceof Error ? refusal.message : text.messengerConnectFailed);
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
		{#if isLoading}
			<div role="status" aria-busy="true" class="grid gap-4">
				<span class="sr-only">{text.messengerLoading}</span>
				<div class="flex h-5 items-center" aria-hidden="true"><Skeleton class="h-3.5 w-48 max-w-full" /></div>
				{#each [0, 1] as field (field)}
					<div class="grid gap-2" aria-hidden="true"><div class="flex h-3.5 items-center"><Skeleton class="h-3.5 w-20" /></div><Skeleton class="h-9 w-full" /></div>
				{/each}
				<div aria-hidden="true"><Button disabled>{text.messengerConnect}</Button></div>
			</div>
		{:else if !requirement}
			<p class="text-sm text-muted-foreground">{text.messengerUnavailable}</p>
		{:else}
			{#if connectedAs}
				<p class="text-sm text-muted-foreground">
					{text.messengerConnectedAs.replace('{name}', connectedAs)}
				</p>
			{:else if hasConnected}
				<p class="text-sm text-muted-foreground">{text.messengerAlreadyConnected}</p>
			{/if}
			{#each requirement.fields as field (field.name)}
				<div class="grid gap-2">
					<Label for="{field.name}-{fieldID}">{field.label}</Label>
					<Input
						id="{field.name}-{fieldID}"
						type={field.isSecret ? 'password' : 'text'}
						bind:value={answers[field.name]}
						autocomplete={field.isSecret ? 'current-password' : 'username'}
					/>
				</div>
			{/each}
			<div>
				<Button onclick={connect} disabled={isConnecting}>
					{hasConnected ? text.messengerReconnect : text.messengerConnect}
				</Button>
			</div>
		{/if}
	</Card.Content>
</Card.Root>
