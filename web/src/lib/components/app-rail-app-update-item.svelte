<script lang="ts">
	import DownloadIcon from '@lucide/svelte/icons/download';
	import { onMount } from 'svelte';
	import { toast } from 'svelte-sonner';
	import * as Sidebar from '$lib/components/ui/sidebar/index.js';
	import { Spinner } from '$lib/components/ui/spinner';
	import { appRailMode } from '$lib/components/app-rail-mode.svelte';
	import { announceAppUpdateReady, type AppUpdateReadyText } from '$lib/native-shell/app-update-ready-notice';
	import { tauriAppUpdate } from '$lib/native-shell/app-update-tauri';
	import { appUpdate } from '$lib/native-shell/app-update.svelte';
	import { shellPlatform } from '$lib/native-shell/shell';

	let { label, updatingLabel, readyText }: { label: string; updatingLabel: string; readyText: AppUpdateReadyText } = $props();

	const update = $derived(appUpdate.state.available);
	const isInstalling = $derived(appUpdate.state.isInstalling);
	const shownLabel = $derived(isInstalling ? updatingLabel : label);

	onMount(() => appUpdate.watch(shellPlatform(), tauriAppUpdate, window));

	async function install() {
		const outcome = await appUpdate.install();
		if (outcome === 'installed') announceAppUpdateReady(readyText, appUpdate.relaunch);
		if (outcome === 'failed') toast.error(readyText.appUpdateFailed);
	}
</script>

{#if update}
	<Sidebar.MenuItem>
		<Sidebar.MenuButton
			tooltipContent={appRailMode.mode === 'collapsed' ? `${shownLabel} ${update.version}` : undefined}
			aria-label={`${shownLabel} ${update.version}`}
			aria-disabled={isInstalling}
			onclick={install}
		>
			{#if isInstalling}<Spinner />{:else}<DownloadIcon class="text-brand" />{/if}
			<span class="min-w-0 truncate">{shownLabel}</span>
			<span class="ml-auto shrink-0 text-xs text-muted-foreground tabular-nums">{update.version}</span>
		</Sidebar.MenuButton>
	</Sidebar.MenuItem>
{/if}
