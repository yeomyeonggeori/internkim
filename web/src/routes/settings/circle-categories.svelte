<script lang="ts">
	import * as Field from '$lib/components/ui/field';
	import * as ToggleGroup from '$lib/components/ui/toggle-group';
	import { categoryName, normalizeCategoryGrants, type DataRoomCategory } from '$lib/data-room/model';
	import { dataRoomText } from '$lib/data-room/text';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import SettingsFold from './settings-fold.svelte';
	import SettingsRow from './settings-row.svelte';

	let {
		categories,
		chosen = $bindable([]),
		isDisabled = false
	}: { categories: DataRoomCategory[]; chosen?: string[]; isDisabled?: boolean } = $props();

	const text = createPageText(dataRoomText);
	const fieldID = $props.id();

	const mainCategories = $derived(categories.filter((category) => !category.parent));
	const dividedCategories = $derived(mainCategories.filter((category) => subcategoriesOf(category).length > 0));
	const chosenSubcategories = $derived(categories.filter((category) => category.parent && chosen.includes(category.code)));
	const foldLabel = $derived(
		chosenSubcategories.length > 0
			? text.chosenSubcategories.replace('{count}', String(chosenSubcategories.length))
			: text.chooseSubcategories
	);

	function subcategoriesOf(category: DataRoomCategory): DataRoomCategory[] {
		return categories.filter((candidate) => candidate.parent === category.code);
	}

	function chosenAmong(offered: DataRoomCategory[]): string[] {
		return offered.filter((category) => chosen.includes(category.code)).map((category) => category.code);
	}

	function chosenUnder(category: DataRoomCategory): string[] {
		const offered = subcategoriesOf(category);
		return chosen.includes(category.code) ? offered.map((subcategory) => subcategory.code) : chosenAmong(offered);
	}

	function choose(offered: DataRoomCategory[], wanted: string[]): void {
		const chosenElsewhere = chosen.filter((code) => !offered.some((category) => category.code === code));
		chosen = normalizeCategoryGrants([...chosenElsewhere, ...wanted], categories) ?? [];
	}
</script>

{#snippet choices(offered: DataRoomCategory[])}
	{#each offered as category (category.code)}
		<ToggleGroup.Item value={category.code}>{categoryName(category, currentLocale.value)}</ToggleGroup.Item>
	{/each}
{/snippet}

<Field.Field>
	<Field.Label id="{fieldID}-categories">{text.readableCategories}</Field.Label>
	<ToggleGroup.Root
		type="multiple"
		variant="outline"
		spacing={1.5}
		aria-labelledby="{fieldID}-categories"
		aria-describedby="{fieldID}-categories-about"
		bind:value={() => chosenAmong(mainCategories), (wanted) => choose(mainCategories, wanted)}
		disabled={isDisabled}
		class="flex-wrap justify-start"
	>
		{@render choices(mainCategories)}
	</ToggleGroup.Root>
	<Field.Description id="{fieldID}-categories-about">{text.readableCategoriesDescription}</Field.Description>
</Field.Field>

{#if dividedCategories.length > 0}
	<div class="overflow-hidden rounded-lg border">
		<SettingsFold label={foldLabel}>
			{#each dividedCategories as category (category.code)}
				<SettingsRow title={categoryName(category, currentLocale.value)}>
					{#snippet below()}
						<ToggleGroup.Root
							type="multiple"
							variant="outline"
							size="sm"
							spacing={1.5}
							aria-label={text.subcategoriesOf.replace('{category}', categoryName(category, currentLocale.value))}
							bind:value={() => chosenUnder(category), (wanted) => choose(subcategoriesOf(category), wanted)}
							disabled={isDisabled || chosen.includes(category.code)}
							class="flex-wrap justify-start"
						>
							{@render choices(subcategoriesOf(category))}
						</ToggleGroup.Root>
					{/snippet}
				</SettingsRow>
			{/each}
		</SettingsFold>
	</div>
{/if}
