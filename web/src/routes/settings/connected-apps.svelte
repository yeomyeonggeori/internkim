<script lang="ts">
	import PageNotice from '$lib/components/page-notice.svelte';
	import { Button } from '$lib/components/ui/button';
	import { disconnectApp, type ConnectedApp } from '$lib/connected-apps';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { userFacingFailure } from '$lib/user-facing-failure';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import { onMount } from 'svelte';
	import { toast } from 'svelte-sonner';
	import SettingsBlock from './settings-block.svelte';
	import { connectedAppsRead } from './settings-reads';
	import SettingsRow from './settings-row.svelte';
	import { companySettingsText } from './text';

	const text = createPageText(companySettingsText);

	const apps = $derived(connectedAppsRead.value ?? []);
	let loadError = $state('');
	let disconnectingID = $state('');

	async function load(isAfterChange = false) {
		loadError = '';
		try {
			await (isAfterChange ? connectedAppsRead.refresh() : connectedAppsRead.read());
		} catch (error) {
			loadError = userFacingFailure('the connected apps could not be loaded', error, { failed: text.connectedAppsLoadFailed });
		}
	}

	async function disconnect(app: ConnectedApp) {
		disconnectingID = app.clientID;
		try {
			await disconnectApp(app.clientID);
			toast.success(text.appDisconnected);
			await load(true);
		} catch (error) {
			toast.error(userFacingFailure('settings connected apps request failed', error, { failed: text.connectedAppsLoadFailed }));
		} finally {
			disconnectingID = '';
		}
	}

	onMount(load);
</script>

{#if loadError}<PageNotice icon={TriangleAlertIcon} title={loadError} />{/if}

{#if apps.length > 0}
	<SettingsBlock title={text.connectedApps} description={text.connectedAppsDescription} isList>
		{#each apps as app (app.clientID)}
			<SettingsRow title={app.name} description={text.connectedOn.replace('{date}', new Date(app.grantedAt).toLocaleDateString())} isListItem>
				{#snippet control()}
					<Button
						variant="ghost"
						size="sm"
						aria-label={text.disconnectNamedApp.replace('{name}', app.name)}
						onclick={() => disconnect(app)}
						disabled={disconnectingID === app.clientID}
					>
						{text.disconnectApp}
					</Button>
				{/snippet}
			</SettingsRow>
		{/each}
	</SettingsBlock>
{/if}
