<script lang="ts">
	import * as Select from '$lib/components/ui/select';
	import { dataRoomCompanyText } from '$lib/data-room/company-text';
	import { unlistedCategory, type CompanyFieldRow } from '$lib/data-room/company-fields';
	import { categoryName } from '$lib/data-room/model';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import type { CompanyFieldsState } from './company-fields-state.svelte';

	let { fields, row, fieldName }: { fields: CompanyFieldsState; row: CompanyFieldRow; fieldName: string } = $props();

	const text = $derived(dataRoomCompanyText[currentLocale.value].settings);
	const categories = $derived(fields.categories.filter((category) => category.code !== unlistedCategory));
	const chosenName = $derived.by(() => {
		if (row.categoryCode === unlistedCategory) return text.unlisted;
		const chosen = categories.find((category) => category.code === row.categoryCode);
		return chosen ? categoryName(chosen, currentLocale.value) : row.categoryCode;
	});
</script>

<Select.Root
	type="single"
	bind:value={() => row.categoryCode, (wanted) => void fields.move(row, wanted)}
	disabled={fields.isLocked(row)}
>
	<Select.Trigger class="w-full" aria-label={text.categoryOf.replace('{field}', fieldName)}>
		<span class="truncate">{chosenName}</span>
	</Select.Trigger>
	<Select.Content class="max-h-80">
		<Select.Item value={unlistedCategory} label={text.unlisted} />
		<Select.Separator />
		{#each categories as category (category.code)}
			<Select.Item value={category.code} label={categoryName(category, currentLocale.value)} class={category.parent ? 'pl-6' : 'font-medium'} />
		{/each}
	</Select.Content>
</Select.Root>
