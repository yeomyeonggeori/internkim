<script lang="ts">
	import PageNotice from '$lib/components/page-notice.svelte';
	import { Button } from '$lib/components/ui/button';
	import * as Select from '$lib/components/ui/select';
	import { chooseConnectedAppPermission, disconnectApp, type ConnectedApp } from '$lib/connected-apps';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { publicAPIPermissionOf, publicAPIPermissions, type PublicAPIPermission } from '$lib/public-api-permission';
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
	let changingID = $state('');

	const permissionLabels = $derived<Record<PublicAPIPermission, string>>({
		read: text.personalAccessTokenReads,
		write: text.personalAccessTokenWrites,
		delete: text.personalAccessTokenDeletes
	});

	async function load(isAfterChange = false) {
		loadError = '';
		try {
			await (isAfterChange ? connectedAppsRead.refresh() : connectedAppsRead.read());
		} catch (error) {
			loadError = userFacingFailure('the connected apps could not be loaded', error, { failed: text.connectedAppsLoadFailed });
		}
	}

	async function change(app: ConnectedApp, isChanged: string, changing: () => Promise<void>) {
		changingID = app.clientID;
		try {
			await changing();
			toast.success(isChanged);
			await load(true);
		} catch (error) {
			toast.error(userFacingFailure('settings connected apps request failed', error, { failed: text.connectedAppsLoadFailed }));
		} finally {
			changingID = '';
		}
	}

	async function choosePermission(app: ConnectedApp, chosen: string) {
		const permission = publicAPIPermissionOf(chosen);
		if (!permission || permission === app.permission) return;
		await change(app, text.appPermissionChanged, () => chooseConnectedAppPermission(app.clientID, permission));
	}

	const disconnect = (app: ConnectedApp) => change(app, text.appDisconnected, () => disconnectApp(app.clientID));

	onMount(load);
</script>

{#if loadError}<PageNotice icon={TriangleAlertIcon} title={loadError} />{/if}

{#if apps.length > 0}
	<SettingsBlock title={text.connectedApps} description={text.connectedAppsDescription} isList>
		{#each apps as app (app.clientID)}
			<SettingsRow title={app.name} description={text.connectedOn.replace('{date}', new Date(app.grantedAt).toLocaleDateString())} isListItem>
				{#snippet control()}
					<Select.Root
						type="single"
						bind:value={() => app.permission, (chosen) => choosePermission(app, chosen)}
						disabled={changingID === app.clientID}
					>
						<Select.Trigger aria-label={text.permissionOfNamedApp.replace('{name}', app.name)}>{permissionLabels[app.permission]}</Select.Trigger>
						<Select.Content><Select.Group>
							{#each publicAPIPermissions as choice (choice)}
								<Select.Item value={choice} label={permissionLabels[choice]}>{permissionLabels[choice]}</Select.Item>
							{/each}
						</Select.Group></Select.Content>
					</Select.Root>
					<Button
						variant="ghost"
						size="sm"
						aria-label={text.disconnectNamedApp.replace('{name}', app.name)}
						onclick={() => disconnect(app)}
						disabled={changingID === app.clientID}
					>
						{text.disconnectApp}
					</Button>
				{/snippet}
			</SettingsRow>
		{/each}
	</SettingsBlock>
{/if}
