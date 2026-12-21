<script lang="ts">
	import { userFacingFailure } from '$lib/user-facing-failure';
	import { Button } from '$lib/components/ui/button';
	import * as Card from '$lib/components/ui/card';
	import * as Empty from '$lib/components/ui/empty';
	import { disconnectApp, type ConnectedApp } from '$lib/connected-apps';
	import PendingRow from './pending-row.svelte';
	import { connectedAppsRead } from './settings-reads';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { onMount } from 'svelte';
	import PageNotice from '$lib/components/page-notice.svelte';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import { toast } from 'svelte-sonner';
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

<Card.Root>
	<Card.Header>
		<Card.Title>{text.connectedApps}</Card.Title>
		<Card.Description>{text.connectedAppsDescription}</Card.Description>
	</Card.Header>
	{#if connectedAppsRead.value === undefined && !loadError}
		<Card.Content><PendingRow label={text.connectedApps} /></Card.Content>
	{:else}
		<Card.Content>
			{#if apps.length === 0 && !loadError}
				<Empty.Root class="min-h-16 p-3">
					<Empty.Header><Empty.Title>{text.noConnectedApps}</Empty.Title></Empty.Header>
				</Empty.Root>
			{:else}
				<ul class="grid gap-2">
					{#each apps as app (app.clientID)}
						<li class="flex items-center justify-between gap-4 rounded-md border px-4 py-3">
							<div class="grid gap-0.5">
								<span class="text-sm font-medium">{app.name}</span>
								<span class="text-xs text-muted-foreground">
									{text.connectedOn.replace('{date}', new Date(app.grantedAt).toLocaleDateString())}
								</span>
							</div>
							<Button
								variant="ghost"
								size="sm"
								onclick={() => disconnect(app)}
								disabled={disconnectingID === app.clientID}
							>
								{text.disconnectApp}
							</Button>
						</li>
					{/each}
				</ul>
			{/if}
		</Card.Content>
	{/if}
</Card.Root>
