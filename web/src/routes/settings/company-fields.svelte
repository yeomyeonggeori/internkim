<script lang="ts">
	import PageNotice from '$lib/components/page-notice.svelte';
	import * as Card from '$lib/components/ui/card';
	import type { CompanyFieldGroup, CompanyFieldRow } from '$lib/data-room/company-fields';
	import { dataRoomCompanyText } from '$lib/data-room/company-text';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import { onMount } from 'svelte';
	import CompanyFieldTable from './company-field-table.svelte';
	import { CompanyFieldsState } from './company-fields-state.svelte';
	import SettingsFold from './settings-fold.svelte';
	import SettingsNote from './settings-note.svelte';

	const filledGroups: CompanyFieldGroup[] = ['profile', 'metric', 'record'];

	const text = createPageText(dataRoomCompanyText);
	const fields = new CompanyFieldsState(text);
	const titleID = $props.id();

	const shownGroups = $derived(
		filledGroups.map((group) => ({ label: text.settings.kinds[group], rows: fields.rowsOf(group) })).filter(({ rows }) => rows.length > 0)
	);
	const emptyFields = $derived(fields.rowsOf('empty'));
	const emptyFieldsLabel = $derived(text.settings.kinds.empty.replace('{count}', String(emptyFields.length)));

	onMount(() => void fields.load());
</script>

{#snippet labelledTable(label: string, rows?: CompanyFieldRow[])}
	<h3 class="mt-1 -mb-1 text-[13px] leading-4.5 font-medium text-muted-foreground">{label}</h3>
	<Card.Root class="gap-0 py-0"><CompanyFieldTable {fields} {label} {rows} /></Card.Root>
{/snippet}

{#if fields.loadError}<PageNotice icon={TriangleAlertIcon} title={fields.loadError} />{/if}

<section aria-labelledby={titleID} class="grid min-w-0 gap-3">
	<div class="grid min-w-0 gap-0.5 break-keep">
		<h2 id={titleID} data-slot="settings-block-title" class="text-base leading-6 font-semibold">{text.settings.title}</h2>
		<p class="text-sm leading-5 text-pretty text-muted-foreground">{text.settings.description}</p>
	</div>
	{#if fields.rows}
		{#each shownGroups as { label, rows } (label)}{@render labelledTable(label, rows)}{/each}
		{#if emptyFields.length > 0}
			<Card.Root class="gap-0 py-0">
				<SettingsFold label={emptyFieldsLabel}>
					<CompanyFieldTable {fields} label={emptyFieldsLabel} rows={emptyFields} />
				</SettingsFold>
			</Card.Root>
		{/if}
	{:else if fields.loadError}
		<Card.Root class="gap-0 py-0"><SettingsNote>{fields.loadError}</SettingsNote></Card.Root>
	{:else}
		<p role="status" aria-busy="true" aria-label={text.settings.title} class="sr-only"></p>
		{@render labelledTable(text.settings.kinds.profile)}
	{/if}
</section>
