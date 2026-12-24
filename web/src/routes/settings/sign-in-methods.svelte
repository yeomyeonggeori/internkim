<script lang="ts">
	import { userFacingFailure } from '$lib/user-facing-failure';
	import PageNotice from '$lib/components/page-notice.svelte';
	import { Badge } from '$lib/components/ui/badge';
	import { Button } from '$lib/components/ui/button';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { servesCompanies } from '$lib/supabase';
	import {
		forgetPasskey,
		isPasskeySupported,
		refusalOf,
		registerPasskey,
		type Passkey
	} from '$lib/supabase-passkey';
	import FingerprintIcon from '@lucide/svelte/icons/fingerprint';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import { onMount } from 'svelte';
	import { toast } from 'svelte-sonner';
	import SettingsBlock from './settings-block.svelte';
	import SettingsNote from './settings-note.svelte';
	import { passkeysRead } from './settings-reads';
	import SettingsRow from './settings-row.svelte';
	import SignInPassword from './sign-in-password.svelte';
	import { companySettingsText } from './text';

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

{#snippet registration()}
	<Button variant="outline" onclick={add} disabled={isRegistering}><PlusIcon />{text.addPasskey}</Button>
{/snippet}

<SettingsBlock title={text.signInMethods} description={text.signInDescription} actions={isKnownUnsupported ? undefined : registration}>
	{#if isKnownUnsupported}
		<SettingsNote>{text.passkeysUnsupported}</SettingsNote>
	{:else if passkeysRead.value === undefined && !loadError}
		<SettingsRow icon={FingerprintIcon} title={text.passkeys} isPending />
	{:else if passkeys.length === 0 && !loadError}
		<SettingsNote>{text.noPasskeys}</SettingsNote>
	{/if}
	{#each passkeys as passkey (passkey.id)}
		<SettingsRow
			icon={FingerprintIcon}
			title={nameOf(passkey)}
			description="{withDate(text.addedOn, passkey.createdAt)} · {usageOf(passkey)}"
		>
			{#snippet tags()}<Badge variant="secondary">{text.passkey}</Badge>{/snippet}
			{#snippet control()}
				<Button
					variant="ghost"
					size="sm"
					aria-label={text.removeNamedPasskey.replace('{name}', nameOf(passkey))}
					onclick={() => remove(passkey)}
					disabled={removingID === passkey.id}
				>
					{text.removePasskey}
				</Button>
			{/snippet}
		</SettingsRow>
	{/each}
	{#if servesCompanies()}<SignInPassword />{/if}
</SettingsBlock>
