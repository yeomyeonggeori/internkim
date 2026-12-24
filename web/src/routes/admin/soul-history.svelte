<script lang="ts">
	import * as AlertDialog from '$lib/components/ui/alert-dialog';
	import { Badge } from '$lib/components/ui/badge';
	import { Button } from '$lib/components/ui/button';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { displayPersonName } from '$lib/person-name.svelte';
	import { isSupabaseConfigured } from '$lib/supabase-session';
	import { onMount } from 'svelte';
	import SettingsBlock from '../settings/settings-block.svelte';
	import SettingsFold from '../settings/settings-fold.svelte';
	import SettingsNote from '../settings/settings-note.svelte';
	import { companyPeopleRead } from '../settings/settings-reads';
	import SettingsRow from '../settings/settings-row.svelte';
	import { shortDay } from '../settings/short-day';
	import type { SoulRevision } from './learning-soul-api';
	import type { LearningSoulState } from './learning-soul-state.svelte';
	import { learningSoulText } from './learning-soul-text';
	import SoulChanges from './soul-changes.svelte';

	let { principles }: { principles: LearningSoulState } = $props();

	const text = createPageText(learningSoulText);
	const revertVersion = $derived(String(principles.revertTarget?.version ?? ''));

	onMount(() => {
		if (!isSupabaseConfigured() || companyPeopleRead.value) return;
		companyPeopleRead.read().catch((failure: unknown) => console.warn('the administrators in the history could not be named', failure));
	});

	function administratorOf(revision: SoulRevision): string {
		const administrator = companyPeopleRead.value?.find((person) => person.personID === revision.author);
		return administrator ? displayPersonName(administrator.name) : text.administrator;
	}

	function authorOf(revision: SoulRevision): string {
		if (revision.origin === 'administrator') return administratorOf(revision);
		const authors: Record<string, string> = { initial: text.initial, reflection: text.reflection, default: text.default };
		return authors[revision.origin] ?? revision.origin;
	}

	function titleOf(revision: SoulRevision): string {
		return `${text.version.replace('{version}', String(revision.version))} · ${authorOf(revision)}`;
	}

	function detailOf(revision: SoulRevision): string {
		const isDated = !Number.isNaN(Date.parse(revision.createdAt));
		return [isDated ? shortDay(revision.createdAt, currentLocale.value) : '', revision.reason].filter(Boolean).join(' · ');
	}
</script>

{#snippet revertAction()}
	<Button variant="outline" disabled={principles.isSaving} onclick={() => principles.askToRevert()}>{text.revert}</Button>
{/snippet}

<SettingsBlock title={text.history}>
	{#if principles.soul && principles.history}
		<SettingsRow title={titleOf(principles.soul)} description={detailOf(principles.soul)} control={principles.canRevert ? revertAction : undefined}>
			{#snippet tags()}<Badge variant="secondary">{text.current}</Badge>{/snippet}
		</SettingsRow>
		{#if principles.soul.origin !== 'initial'}
			<SettingsFold label={text.whatChanged}>
				<div class="px-4 py-3"><SoulChanges changes={principles.changesOf(principles.soul)} /></div>
			</SettingsFold>
		{/if}
		{#if principles.earlier.length}
			<SettingsFold label={text.earlierVersions.replace('{count}', String(principles.earlier.length))}>
				<div role="list" class="divide-y">
					{#each principles.earlier as revision (revision.version)}
						{#snippet changes()}<SoulChanges changes={principles.changesOf(revision)} />{/snippet}
						<SettingsRow title={titleOf(revision)} description={detailOf(revision)} isListItem below={revision.origin === 'initial' ? undefined : changes} />
					{/each}
				</div>
			</SettingsFold>
		{/if}
	{:else if principles.loadError}
		<SettingsNote>{text.historyFailed}</SettingsNote>
	{:else}
		<SettingsRow title={text.history} isPending />
	{/if}
</SettingsBlock>

<AlertDialog.Root bind:open={principles.isConfirmingRevert}>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>{text.revertTitle}</AlertDialog.Title>
			<AlertDialog.Description>{text.revertDescription.replace('{version}', revertVersion)}</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel disabled={principles.isSaving}>{text.cancel}</AlertDialog.Cancel>
			<AlertDialog.Action loading={principles.isSaving} disabled={principles.isSaving} onclick={() => void principles.revertLatest()}>
				{text.revertConfirm.replace('{version}', revertVersion)}
			</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
