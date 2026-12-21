<script lang="ts">
	import { userFacingFailure } from '$lib/user-facing-failure';
	import * as Dialog from '$lib/components/ui/dialog';
	import * as Field from '$lib/components/ui/field';
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import { Checkbox } from '$lib/components/ui/checkbox';
	import { invokeTool } from '$lib/public-api-call';
	import { normalizeCategoryGrants, categoryName, circleName, type DataRoomCategory } from '$lib/data-room/model';
	import type { ListedCircle } from '$lib/data-room/schemas';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { dataRoomText } from '$lib/data-room/text';
	import CircleChannelSwitch from './circle-channel-switch.svelte';
	let {
		circles,
		areCirclesFresh,
		categories,
		onSaved
	}: { circles: ListedCircle[]; areCirclesFresh: boolean; categories: DataRoomCategory[]; onSaved: () => Promise<void> } = $props();
	const text = createPageText(dataRoomText);
	const fieldID = $props.id();
	let isOpen = $state(false);
	let isSaving = $state(false);
	let id = $state('');
	let name = $state('');
	let readableCategories = $state<string[]>([]);
	let errorMessage = $state('');
	let isExisting = $state(false);
	const parents = $derived(categories.filter((category) => !category.parent));
	const editedCircle = $derived(isExisting ? circles.find((circle) => circle.id === id) : undefined);
	const isDefault = $derived(editedCircle?.isDefault ?? false);
	const title = $derived(editedCircle ? circleName(editedCircle, currentLocale.value) : text.createCircle);

	function edit(circle?: ListedCircle) {
		id = circle?.id ?? '';
		name = circle && !circle.isDefault ? circle.name : '';
		readableCategories = circle?.readableCategories ?? [];
		isExisting = !!circle;
		errorMessage = '';
		isOpen = true;
	}

	function toggle(categoryCode: string, checked: boolean) {
		readableCategories =
			normalizeCategoryGrants(
				checked
					? [...readableCategories, categoryCode]
					: readableCategories.filter((value) => value !== categoryCode),
				categories
			) ?? [];
	}

	async function save(event: SubmitEvent) {
		event.preventDefault();
		isSaving = true;
		errorMessage = '';
		try {
			await invokeTool('circle_update', isDefault ? { id, readableCategories } : { id, name, readableCategories });
			await onSaved();
			isOpen = false;
		} catch (error) {
			errorMessage = userFacingFailure('settings circle editor request failed', error, { failed: text.loadFailed });
		} finally {
			isSaving = false;
		}
	}
</script>

<div class="flex flex-wrap items-center gap-2">
	<Button variant="outline" onclick={() => edit()}>{text.createCircle}</Button
	>{#each circles as circle (circle.id)}<Button
			variant="ghost"
			size="sm"
			disabled={!areCirclesFresh}
			onclick={() => edit(circle)}
			>{circleName(circle, currentLocale.value)}</Button
		>{/each}
</div>
<Dialog.Root bind:open={isOpen}
	><Dialog.Content class="max-h-[85vh] overflow-auto sm:max-w-2xl"
		><Dialog.Header
			><Dialog.Title>{title}</Dialog.Title><Dialog.Description
				>{text.circleDescription}</Dialog.Description
			></Dialog.Header
		>
		<form onsubmit={save} class="grid gap-5">
			{#if !isDefault}<Field.Group
					><Field.Field
						><Field.Label for="{fieldID}-name">{text.circleName}</Field.Label><Input
							id="{fieldID}-name"
							required
							bind:value={name}
							disabled={isSaving}
						/></Field.Field
					><Field.Field
						><Field.Label for="{fieldID}-id">{text.circleID}</Field.Label><Input
							id="{fieldID}-id"
							required
							pattern="[a-z][a-z0-9\-]*"
							placeholder="sales-team"
							bind:value={id}
							disabled={isExisting || isSaving}
						/><Field.Description>{text.circleIDDescription}</Field.Description></Field.Field
					></Field.Group
				>{/if}
			{#if editedCircle}<CircleChannelSwitch circle={editedCircle} onChanged={onSaved} />{/if}
			<div class="grid gap-4 sm:grid-cols-2">
				{#each parents as parent (parent.code)}<fieldset class="grid gap-2">
						<legend class="sr-only">{categoryName(parent, currentLocale.value)}</legend>
						<div class="flex items-center gap-2">
							<Checkbox
								id="{fieldID}-{parent.code}"
								checked={readableCategories.includes(parent.code)}
								onCheckedChange={(checked) => toggle(parent.code, checked === true)}
							/><label for="{fieldID}-{parent.code}" class="text-sm font-medium"
								>{parent.code} · {categoryName(parent, currentLocale.value)}</label
							>
						</div>
						{#each categories.filter((category) => category.parent === parent.code) as child (child.code)}<div
								class="ml-5 flex items-center gap-2"
							>
								<Checkbox
									id="{fieldID}-{child.code}"
									checked={readableCategories.includes(parent.code) ||
										readableCategories.includes(child.code)}
									disabled={readableCategories.includes(parent.code)}
									onCheckedChange={(checked) => toggle(child.code, checked === true)}
								/><label for="{fieldID}-{child.code}" class="text-sm"
									>{child.code} · {categoryName(child, currentLocale.value)}</label
								>
							</div>{/each}
					</fieldset>{/each}
			</div>
			{#if errorMessage}<p role="alert" class="text-sm text-destructive">
					{errorMessage}
				</p>{/if}<Dialog.Footer
				><Button type="submit" disabled={isSaving}>{text.save}</Button></Dialog.Footer
			>
		</form>
	</Dialog.Content></Dialog.Root
>
