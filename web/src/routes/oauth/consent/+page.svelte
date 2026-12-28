<script lang="ts">
	import { page } from '$app/state';
	import * as Alert from '$lib/components/ui/alert';
	import { Button } from '$lib/components/ui/button';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { Spinner } from '$lib/components/ui/spinner';
	import * as Card from '$lib/components/ui/card';
	import * as Field from '$lib/components/ui/field';
	import * as Select from '$lib/components/ui/select';
	import WebAuthGate from '$lib/components/web-auth-gate.svelte';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { allowConnection, answerConsent, consentRequestOf, type ConsentRequest } from '$lib/connected-apps';
	import {
		publicAPIPermissions,
		unchosenConnectedAppPermission,
		type PublicAPIPermission
	} from '$lib/public-api-permission';
	import { hostOf, returnsToThisComputer } from '$lib/consent-return';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import { consentText } from './consent-text';

	let { data } = $props();

	const text = createPageText(consentText);
	const authorizationID = $derived(page.url.searchParams.get('authorization_id') ?? '');

	let request = $state<ConsentRequest | null>(null);
	let isAnswering = $state(false);
	let failure = $state('');
	let permission = $state<PublicAPIPermission>(unchosenConnectedAppPermission);

	const details = $derived(request?.kind === 'asking' ? request.details : null);
	const isReading = $derived(request === null && authorizationID !== '');
	const isDisabled = $derived(details === null || isAnswering);
	const askingParts = $derived(text.asking.split(/(\{client\}|\{email\})/));
	const clientName = $derived(details ? details.client.name || hostOf(details.redirect_uri) : '');
	const signedInEmail = $derived(details?.user.email ?? data.session?.email ?? '');

	const permissionLabels = $derived<Record<PublicAPIPermission, string>>({
		read: text.reads,
		write: text.writes,
		delete: text.deletes
	});

	$effect(() => {
		if (!data.session?.authenticated || !authorizationID) return;
		consentRequestOf(authorizationID).then((read) => {
			if (read.kind === 'decided') location.assign(read.redirectURL);
			request = read;
		});
	});

	async function answer(isApproved: boolean) {
		if (request?.kind !== 'asking') return;
		isAnswering = true;
		failure = '';
		try {
			const clientID = request.details.client.id;
			location.assign(
				isApproved
					? await allowConnection(authorizationID, clientID, permission)
					: await answerConsent(authorizationID, false)
			);
		} catch (refusal) {
			failure = refusal instanceof Error ? refusal.message : text.unreadable;
			isAnswering = false;
		}
	}
</script>

<svelte:head><title>{text.title}</title></svelte:head>

{#snippet inlineValue(value: string, pendingWidth: string)}
	{#if value}{value}{:else}<Skeleton aria-hidden="true" class="inline-block h-3.5 align-middle {pendingWidth}" />{/if}
{/snippet}

<main class="flex min-h-dvh flex-1 items-center justify-center p-4 sm:p-6">
	<WebAuthGate session={data.session} returnPath={page.url.pathname + page.url.search}>
		<div class="mx-auto min-h-120 w-full max-w-sm">
			<Card.Root>
				<Card.Header>
					<Card.Title class="text-2xl">{text.title}</Card.Title>
					{#if !authorizationID}
						<Card.Description>{text.missing}</Card.Description>
					{:else if request?.kind === 'unreadable'}
						<Card.Description>{text.unreadable}</Card.Description>
					{:else if request?.kind === 'decided'}
						<Card.Description role="status" class="flex items-center gap-2"><Spinner />{text.redirecting}</Card.Description>
					{:else}
						{#if !details}<span role="status" class="sr-only">{text.reading}</span>{/if}
						<div data-slot="card-description" class="text-muted-foreground text-sm" aria-busy={!details}>
							{#each askingParts as part, index (index)}{#if part === '{client}'}{@render inlineValue(clientName, 'w-24')}{:else if part === '{email}'}{@render inlineValue(signedInEmail, 'w-36')}{:else}{part}{/if}{/each}
						</div>
					{/if}
				</Card.Header>
				{#if details || isReading}
					<Card.Content class="space-y-4">
						<p class="text-sm">{text.grants}</p>
						<Field.Field>
							<Field.Label for="connected-app-permission">{text.permission}</Field.Label>
							<Select.Root type="single" bind:value={permission} disabled={isDisabled}>
								<Select.Trigger id="connected-app-permission">{permissionLabels[permission]}</Select.Trigger>
								<Select.Content><Select.Group>
									{#each publicAPIPermissions as choice (choice)}
										<Select.Item value={choice} label={permissionLabels[choice]}>{permissionLabels[choice]}</Select.Item>
									{/each}
								</Select.Group></Select.Content>
							</Select.Root>
							{#if permission === 'delete'}<Field.Description>{text.deletesWithoutAsking}</Field.Description>{/if}
						</Field.Field>
						{#if !details}
							<div aria-hidden="true" class="flex h-5 items-center"><Skeleton class="h-3.5 w-52" /></div>
						{:else if returnsToThisComputer(details.redirect_uri)}
							<p class="text-sm text-muted-foreground">
								{text.returnsTo.replace('{host}', hostOf(details.redirect_uri))}
							</p>
						{:else}
							<Alert.Root variant="destructive">
								<TriangleAlertIcon />
								<Alert.Description>
									{text.leavesThisComputer.replace('{host}', hostOf(details.redirect_uri))}
								</Alert.Description>
							</Alert.Root>
						{/if}
						<p class="text-sm text-muted-foreground">{text.notStartedByYou}</p>
						{#if failure}
							<p class="text-sm text-destructive">{failure}</p>
						{/if}
						<div class="flex gap-2">
							<Button class="flex-1" variant="outline" disabled={isDisabled} onclick={() => answer(false)}>
								{text.deny}
							</Button>
							<Button class="flex-1" disabled={isDisabled} onclick={() => answer(true)}>
								{text.approve}
							</Button>
						</div>
					</Card.Content>
				{/if}
			</Card.Root>
		</div>
	</WebAuthGate>
</main>
