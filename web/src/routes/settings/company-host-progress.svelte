<script lang="ts">
	import { Spinner } from '$lib/components/ui/spinner';
	import { updatePatienceMilliseconds } from '$lib/host/host-update-model';
	import { hostUpdate } from '$lib/host/host-update.svelte';
	import { filledText as filled } from '$lib/host/host-update-text';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import SettingsNote from './settings-note.svelte';
	import { companySettingsText } from './text';

	const text = createPageText(companySettingsText).companyHost;
	const watch = $derived(hostUpdate.watch);
	const stage = $derived(hostUpdate.stage);
	const settled = $derived(hostUpdate.settled);
	const lastUpdate = $derived(hostUpdate.version?.lastUpdate);
	const refusal = $derived(hostUpdate.confirmation ? '' : hostUpdate.refusal);
</script>

{#snippet failure(sentence: string, reason = '')}
	<SettingsNote>
		<span role="alert" class="text-destructive">{sentence}{#if reason}<br />{reason}{/if}</span>
	</SettingsNote>
{/snippet}

{#if watch && stage}
	<SettingsNote>
		<span role="status" class="flex items-center gap-2">
			<Spinner class="flex-none" />
			{#if stage.kind === 'overdue'}
				{filled(text.overdue, { minutes: String(updatePatienceMilliseconds / 60000), version: watch.fromVersion })}
			{:else if stage.kind === 'restarting'}
				{text.restarting}
			{:else}
				{filled(text.installing, { version: watch.toVersion })}
			{/if}
		</span>
	</SettingsNote>
{:else if settled?.stage.kind === 'finished'}
	<SettingsNote><span role="status">{filled(text.finished, { version: settled.watch.toVersion })}</span></SettingsNote>
{:else if settled?.stage.kind === 'failed'}
	{@render failure(filled(text.failed, { version: settled.watch.fromVersion }), settled.stage.reason)}
{:else if lastUpdate && !lastUpdate.succeeded}
	{@render failure(
		filled(text.lastUpdateFailed, {
			version: lastUpdate.toVersion,
			date: new Date(lastUpdate.finishedAt).toLocaleDateString(currentLocale.value)
		}),
		lastUpdate.error
	)}
{/if}
{#if refusal}{@render failure(refusal)}{/if}
