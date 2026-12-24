<script lang="ts">
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { Switch } from '$lib/components/ui/switch';
	import * as Table from '$lib/components/ui/table';
	import { companyFieldName } from '$lib/data-room/company-field-name';
	import { circlesReading, companyFieldIdentity, type CompanyFieldRow } from '$lib/data-room/company-fields';
	import { dataRoomCompanyText } from '$lib/data-room/company-text';
	import { circleName } from '$lib/data-room/model';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import CompanyFieldCategory from './company-field-category.svelte';
	import type { CompanyFieldsState } from './company-fields-state.svelte';
	import ScrollingSettingsTable from './scrolling-settings-table.svelte';
	import SettingsRow from './settings-row.svelte';

	let { fields, label, rows }: { fields: CompanyFieldsState; label: string; rows?: CompanyFieldRow[] } = $props();

	const text = $derived(dataRoomCompanyText[currentLocale.value]);
	const phone = new MediaQuery('(max-width: 639px)');
	const pendingRows = [0, 1, 2];

	function nameOf(row: CompanyFieldRow): string {
		return companyFieldName(row.kind, row.field, row.names, text, currentLocale.value);
	}

	function readersOf(row: CompanyFieldRow): string {
		const circles = fields.circles ?? [];
		const reading = circlesReading(row.categoryCode, circles, fields.categories);
		if (reading.length === 0) return text.settings.nobody;
		if (reading.length === circles.length) return text.settings.everyone;
		return reading.map((circle) => circleName(circle, currentLocale.value)).join(', ');
	}
</script>

{#snippet columns()}
	<Table.Head class="w-[30%]">{text.settings.field}</Table.Head>
	<Table.Head class="w-[26%]">{text.settings.category}</Table.Head>
	<Table.Head class="w-[26%]">{text.settings.readers}</Table.Head>
	<Table.Head class="w-[18%] text-right">{text.settings.publicPage}</Table.Head>
{/snippet}

{#snippet pendingReaders()}
	{#if !fields.loadError}<Skeleton aria-hidden="true" class="h-3.5 w-24 max-w-full" />{/if}
{/snippet}

{#snippet publicSwitch(row: CompanyFieldRow)}
	<Switch
		aria-label={text.settings.showOnPublicPage.replace('{field}', nameOf(row))}
		bind:checked={() => row.isPublic, (wanted) => void fields.publish(row, wanted)}
		disabled={fields.isLocked(row)}
	/>
{/snippet}

{#if !rows}
	<div aria-hidden="true" class="divide-y sm:hidden">
		{#each pendingRows as row (row)}
			<div class="grid gap-2.5 px-4 py-3">
				<div class="grid gap-0.5">
					<div class="flex h-5 items-center"><Skeleton class="h-3.5 w-20" /></div>
					<div class="flex h-4.5 items-center"><Skeleton class="h-3 w-40" /></div>
				</div>
				<Skeleton class="h-8 w-full" />
			</div>
		{/each}
	</div>
	<div aria-hidden="true" class="max-sm:hidden">
		<ScrollingSettingsTable {label} head={columns}>
			{#each pendingRows as row (row)}
				<Table.Row class="hover:bg-transparent">
					<Table.Cell class="h-12"><Skeleton class="h-3.5 w-20" /></Table.Cell>
					<Table.Cell><Skeleton class="h-3.5 w-28 max-w-full" /></Table.Cell>
					<Table.Cell><Skeleton class="h-3.5 w-24 max-w-full" /></Table.Cell>
					<Table.Cell></Table.Cell>
				</Table.Row>
			{/each}
		</ScrollingSettingsTable>
	</div>
{:else if phone.current}
	<div role="list" aria-label={label} class="divide-y">
		{#each rows as row (companyFieldIdentity(row))}
			<SettingsRow title={nameOf(row)} isListItem>
				{#snippet details()}
					<div class="flex min-h-4.5 items-center text-[13px] leading-4.5 text-muted-foreground">
						{#if fields.circles}{text.settings.readersOf.replace('{circles}', readersOf(row))}{:else}{@render pendingReaders()}{/if}
					</div>
				{/snippet}
				{#snippet control()}
					<span aria-hidden="true" class="text-[13px] text-muted-foreground">{text.settings.publicPage}</span>
					{@render publicSwitch(row)}
				{/snippet}
				{#snippet below()}<CompanyFieldCategory {fields} {row} fieldName={nameOf(row)} />{/snippet}
			</SettingsRow>
		{/each}
	</div>
{:else}
	<ScrollingSettingsTable {label} head={columns}>
		{#each rows as row (companyFieldIdentity(row))}
			<Table.Row>
				<Table.Cell class="font-medium wrap-anywhere">{nameOf(row)}</Table.Cell>
				<Table.Cell><CompanyFieldCategory {fields} {row} fieldName={nameOf(row)} /></Table.Cell>
				<Table.Cell class="text-muted-foreground">
					{#if fields.circles}{readersOf(row)}{:else}{@render pendingReaders()}{/if}
				</Table.Cell>
				<Table.Cell><div class="flex justify-end">{@render publicSwitch(row)}</div></Table.Cell>
			</Table.Row>
		{/each}
	</ScrollingSettingsTable>
{/if}
