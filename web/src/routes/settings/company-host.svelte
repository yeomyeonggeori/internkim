<script lang="ts">
	import { Badge } from '$lib/components/ui/badge';
	import { Button } from '$lib/components/ui/button';
	import { CopyButton } from '$lib/components/ui/copy-button';
	import { filledText as filled } from '$lib/host/host-update-text';
	import { hostUpdate } from '$lib/host/host-update.svelte';
	import type { HostRelease } from '$lib/host/host-version';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import SvelteMarkdown from '@humanspeak/svelte-markdown';
	import { onMount } from 'svelte';
	import CompanyHostProgress from './company-host-progress.svelte';
	import SettingsBlock from './settings-block.svelte';
	import SettingsFold from './settings-fold.svelte';
	import SettingsNote from './settings-note.svelte';
	import SettingsRow from './settings-row.svelte';
	import RowLine from './setup/row-line.svelte';
	import { companySettingsText } from './text';

	let { isAdmin }: { isAdmin: boolean } = $props();

	const text = createPageText(companySettingsText).companyHost;

	let hasRead = $state(false);
	const version = $derived(hostUpdate.version);
	const isReading = $derived(hostUpdate.isReading || !hasRead);
	const actions = $derived(isAdmin && !hostUpdate.watch ? hostUpdate.actions : null);
	const newerRelease = $derived(actions?.kind === 'choices' ? actions.update : null);
	const previousRelease = $derived(actions?.kind === 'choices' ? actions.goBack : null);
	const hasBadge = $derived(isAdmin && !hostUpdate.watch && version?.channel === 'stable' && version.latestStable !== undefined);
	const lastSuccess = $derived(
		!hostUpdate.watch && !hostUpdate.settled && version?.lastUpdate?.succeeded ? version.lastUpdate : null
	);

	onMount(async () => {
		await hostUpdate.read();
		hasRead = true;
	});

	function dateOf(moment: string): string {
		return new Date(moment).toLocaleDateString(currentLocale.value);
	}

	function latestOf(release: HostRelease): string {
		return `${text.latest} ${release.version} · ${filled(text.released, { date: dateOf(release.publishedAt) })}`;
	}
</script>

{#snippet updateBadge()}
	{#if version?.isUpdateAvailable}
		<Badge>{text.updateAvailable}</Badge>
	{:else}
		<Badge variant="secondary">{text.upToDate}</Badge>
	{/if}
{/snippet}

{#snippet updateButton()}
	<Button onclick={() => newerRelease && hostUpdate.confirm(newerRelease, false)}>{text.updateNow}</Button>
{/snippet}

<SettingsBlock title={text.title} description={text.description}>
	{#if version}
		<SettingsRow
			title={version.installedVersion}
			description={text.installedOn[version.channel]}
			tags={hasBadge ? updateBadge : undefined}
			control={newerRelease ? updateButton : undefined}
		>
			{#snippet details()}
				{#if lastSuccess}
					<RowLine>{filled(text.lastUpdateSucceeded, { version: lastSuccess.toVersion, date: dateOf(lastSuccess.finishedAt) })}</RowLine>
				{/if}
			{/snippet}
		</SettingsRow>
		<CompanyHostProgress />
		{#if version.latestStable?.notes}
			<SettingsFold label={latestOf(version.latestStable)}>
				<div class="prose prose-sm max-w-none px-4 py-3.5 break-words dark:prose-invert prose-headings:mt-0 prose-headings:mb-2 prose-headings:text-sm prose-headings:font-medium">
					<SvelteMarkdown source={version.latestStable.notes} options={{ gfm: true }} />
				</div>
			</SettingsFold>
		{:else}
			<SettingsNote>{version.latestStable ? latestOf(version.latestStable) : `${text.latest} · ${text.noStableRelease}`}</SettingsNote>
		{/if}
		{#if previousRelease}
			<SettingsRow title={text.goBack} description={filled(text.goBackDescription, { version: previousRelease.version })}>
				{#snippet control()}
					<Button variant="outline" aria-label={text.goBack} onclick={() => previousRelease && hostUpdate.confirm(previousRelease, true)}>
						{text.confirmGoBack}
					</Button>
				{/snippet}
			</SettingsRow>
		{:else if actions?.kind === 'brew'}
			<div class="grid gap-2 px-4 py-3">
				<RowLine>{text.macHost}</RowLine>
				<div class="flex items-center gap-2">
					<code class="min-w-0 flex-1 overflow-x-auto rounded-md bg-muted px-3 py-2 font-mono text-xs">{text.macCommand}</code>
					<CopyButton text={text.macCommand} />
				</div>
			</div>
		{:else if actions?.kind === 'offStable'}
			<SettingsNote>{text.testingHost}</SettingsNote>
		{:else if actions?.kind === 'unpackaged'}
			<SettingsNote>{text.unpackagedHost}</SettingsNote>
		{/if}
	{:else if isReading}
		<SettingsRow title={text.checking} isPending />
		<SettingsRow title={text.latest} isPending />
	{:else}
		<SettingsRow title={text.unreachable}>
			{#snippet control()}<Button variant="outline" onclick={hostUpdate.read}>{text.checkAgain}</Button>{/snippet}
		</SettingsRow>
	{/if}
</SettingsBlock>
