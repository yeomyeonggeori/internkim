<script lang="ts">
	import { hostInstallCommands, type HostConfiguration } from '$lib/company/host-setup';
	import * as AlertDialog from '$lib/components/ui/alert-dialog';
	import { Button } from '$lib/components/ui/button';
	import * as Code from '$lib/components/ui/code';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { userFacingFailure } from '$lib/user-facing-failure';
	import DownloadIcon from '@lucide/svelte/icons/download';
	import { toast } from 'svelte-sonner';
	import SettingsFold from '../settings-fold.svelte';
	import { hostSetupStatusRead } from '../settings-reads';
	import { downloadHostConfiguration, requestHostConfiguration } from './host-setup-client';
	import RowLine from './row-line.svelte';
	import { hostSetupText } from './text';

	const text = createPageText(hostSetupText);
	const status = $derived(hostSetupStatusRead.value);
	const guideAddress = $derived(
		currentLocale.value === 'ko' ? 'https://docs.intern.kim/ko/quickstart' : 'https://docs.intern.kim/quickstart'
	);
	let configuration = $state<HostConfiguration | null>(null);
	let isDownloading = $state(false);
	let isReplacing = $state(false);
	let isInstallShown = $state(false);

	function askForDownload() {
		if (configuration) return downloadHostConfiguration(configuration);
		if (status?.hasConfiguration) {
			isReplacing = true;
			return;
		}
		void download(false);
	}

	async function download(replaceExisting: boolean) {
		isDownloading = true;
		try {
			configuration = await requestHostConfiguration(replaceExisting);
			downloadHostConfiguration(configuration);
			await hostSetupStatusRead.refresh();
		} catch (error) {
			toast.error(userFacingFailure('settings setup company computer card request failed', error, { failed: text.failed }));
		} finally {
			isDownloading = false;
		}
	}
</script>

<SettingsFold label={text.otherComputer}>
	<div class="grid gap-3 px-4 py-3.5">
		<RowLine>{text.otherComputerDescription}</RowLine>
		<div class="flex flex-wrap gap-2">
			<Button variant="outline" onclick={askForDownload} disabled={!status || isDownloading}>
				<DownloadIcon />{isDownloading ? text.downloading : configuration ? text.downloadAgain : text.download}
			</Button>
			<Button variant="ghost" aria-expanded={isInstallShown} onclick={() => (isInstallShown = !isInstallShown)}>{text.showInstall}</Button>
		</div>
		{#if isInstallShown}
			<RowLine>{text.otherComputerRequirements}</RowLine>
			<RowLine>{text.fileHint}</RowLine>
			<div class="grid gap-1">
				<p class="font-medium">{text.install}</p>
				<RowLine>{text.installDescription}</RowLine>
			</div>
			<Code.Root lang="bash" hideLines code={hostInstallCommands} class="text-xs">
				<Code.CopyButton />
			</Code.Root>
			<RowLine>{text.installHint}</RowLine>
			<a class="justify-self-start underline" href={guideAddress}>{text.guide}</a>
		{/if}
	</div>
</SettingsFold>

<AlertDialog.Root bind:open={isReplacing}>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>{text.replaceTitle}</AlertDialog.Title>
			<AlertDialog.Description>{text.replaceDescription}</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel>{text.cancel}</AlertDialog.Cancel>
			<AlertDialog.Action onclick={() => void download(true)}>{text.replace}</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
