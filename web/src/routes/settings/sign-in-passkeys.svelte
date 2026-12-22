<script lang="ts">
	import { userFacingFailure } from '$lib/user-facing-failure';
	import { Button } from '$lib/components/ui/button';
	import * as Card from '$lib/components/ui/card';
	import * as Empty from '$lib/components/ui/empty';
	import {
		forgetPasskey,
		isPasskeySupported,
		refusalOf,
		registerPasskey,
		type Passkey
	} from '$lib/supabase-passkey';
	import FingerprintIcon from '@lucide/svelte/icons/fingerprint';
	import { onMount } from 'svelte';
	import PageNotice from '$lib/components/page-notice.svelte';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import { toast } from 'svelte-sonner';
	import PendingRow from './pending-row.svelte';
	import { passkeysRead } from './settings-reads';
	import { companySettingsText } from './text';
	import { createPageText } from '$lib/i18n/page-text.svelte';

	const text = createPageText(companySettingsText);
	const isKnownUnsupported = typeof window !== 'undefined' && !isPasskeySupported();

	const passkeys = $derived(passkeysRead.value ?? []);
	let loadError = $state('');
	let removingID = $state('');
	let isRegistering = $state(false);

	function nameOf(passkey: Passkey): string {
		return passkey.name || text.unnamedPasskey;
	}

	function withDate(template: string, moment: string): string {
		return template.replace('{date}', new Date(moment).toLocaleDateString());
	}

	function usageOf(passkey: Passkey): string {
		if (!passkey.lastUsedAt) return text.neverUsed;
		return withDate(text.lastUsedOn, passkey.lastUsedAt);
	}

	async function load(isAfterChange = false) {
		loadError = '';
		try {
			await (isAfterChange ? passkeysRead.refresh() : passkeysRead.read());
		} catch (error) {
			loadError = userFacingFailure('the passkeys could not be loaded', error, { failed: text.passkeysLoadFailed });
		}
	}

	async function add() {
		isRegistering = true;
		try {
			await registerPasskey();
			toast.success(text.passkeyAdded);
			await load(true);
		} catch (error) {
			const refusal = refusalOf(error);
			if (refusal === 'already-registered') toast.error(text.passkeyAlreadyRegistered);
			else if (refusal === 'failed') toast.error(userFacingFailure('the passkey could not be registered', error, { failed: text.passkeyFailed }));
		} finally {
			isRegistering = false;
		}
	}

	async function remove(passkey: Passkey) {
		removingID = passkey.id;
		try {
			await forgetPasskey(passkey.id);
			toast.success(text.passkeyRemoved);
			await load(true);
		} catch (error) {
			toast.error(userFacingFailure('settings sign in passkeys request failed', error, { failed: text.passkeyFailed }));
		} finally {
			removingID = '';
		}
	}

	onMount(load);
</script>

{#if loadError}<PageNotice icon={TriangleAlertIcon} title={loadError} />{/if}

<Card.Root>
	<Card.Header>
		<Card.Title>{text.passkeys}</Card.Title>
		<Card.Description>{text.signInDescription}</Card.Description>
	</Card.Header>
	<Card.Content class="grid gap-4">
		{#if isKnownUnsupported}
			<p class="text-sm text-muted-foreground">{text.passkeysUnsupported}</p>
		{:else}
			{#if passkeysRead.value === undefined && !loadError}
				<PendingRow label={text.passkeys} />
			{:else if passkeys.length === 0 && !loadError}
				<Empty.Root class="min-h-16 p-3"><Empty.Header><Empty.Title>{text.noPasskeys}</Empty.Title></Empty.Header></Empty.Root>
			{:else}
				<ul class="grid gap-2">
					{#each passkeys as passkey (passkey.id)}
						<li class="flex items-center justify-between gap-4 rounded-md border px-4 py-3">
							<div class="grid gap-0.5">
								<span class="text-sm font-medium">{nameOf(passkey)}</span>
								<span class="text-xs text-muted-foreground">
									{withDate(text.addedOn, passkey.createdAt)} · {usageOf(passkey)}
								</span>
							</div>
							<Button
								variant="ghost"
								size="sm"
								onclick={() => remove(passkey)}
								disabled={removingID === passkey.id}
							>
								{text.removePasskey}
							</Button>
						</li>
					{/each}
				</ul>
			{/if}
			<Button class="w-full gap-2" onclick={add} disabled={isRegistering}>
				<FingerprintIcon class="size-4" />
				{text.addPasskey}
			</Button>
		{/if}
	</Card.Content>
</Card.Root>
