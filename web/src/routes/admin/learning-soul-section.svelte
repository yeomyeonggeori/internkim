<script lang="ts">
	import PageNotice from '$lib/components/page-notice.svelte';
	import { Button } from '$lib/components/ui/button';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import { onMount } from 'svelte';
	import SettingsBlock from '../settings/settings-block.svelte';
	import SettingsNote from '../settings/settings-note.svelte';
	import { LearningSoulState } from './learning-soul-state.svelte';
	import { learningSoulText } from './learning-soul-text';
	import { lineFields } from './soul-document';
	import SoulEditorDialog from './soul-editor-dialog.svelte';
	import SoulHistory from './soul-history.svelte';
	import { speechOf } from './soul-words';

	const text = createPageText(learningSoulText);
	const principles = new LearningSoulState(text);

	const current = $derived(principles.current);
	const rows = $derived([
		...lineFields.map((field) => ({ heading: text[field], lines: current?.[field] ?? [] })),
		{ heading: text.speech, lines: current ? [speechOf(current)].filter(Boolean) : [] }
	]);

	onMount(() => principles.load());
</script>

{#if principles.loadError}<PageNotice icon={TriangleAlertIcon} title={principles.loadError} />{/if}

{#snippet editAction()}
	<Button variant="outline" disabled={!current} aria-label={text.editTitle} onclick={() => principles.startEditing()}>{text.edit}</Button>
{/snippet}

<SettingsBlock title={text.title} description={text.description} actions={current || !principles.loadError ? editAction : undefined}>
	{#if !current && principles.loadError}
		<SettingsNote>{principles.loadError}</SettingsNote>
	{:else}
		{#if !current}<p role="status" aria-busy="true" aria-label={text.title} class="sr-only"></p>{/if}
		{#each rows as row (row.heading)}
			<div class="flex flex-wrap gap-x-6 gap-y-2 px-4 py-3.5 text-sm leading-5 break-keep">
				<h3 class="flex-none basis-30 font-medium">{row.heading}</h3>
				{#if !current}
					<div aria-hidden="true" class="grid min-w-0 flex-[1_1_260px] gap-1">
						<div class="flex h-5 items-center"><Skeleton class="h-3.5 w-4/5" /></div>
						<div class="flex h-5 items-center"><Skeleton class="h-3.5 w-1/2" /></div>
					</div>
				{:else if row.lines.length}
					<ul class="grid min-w-0 flex-[1_1_260px] list-disc gap-1 pl-4.5 wrap-anywhere">
						{#each row.lines as line, index (index)}<li>{line}</li>{/each}
					</ul>
				{:else}
					<p class="min-w-0 flex-[1_1_260px] text-muted-foreground">{text.none}</p>
				{/if}
			</div>
		{/each}
	{/if}
</SettingsBlock>

<SoulHistory {principles} />
<SoulEditorDialog {principles} />
