<script lang="ts">
	import { Button } from '$lib/components/ui/button';
	import * as Dialog from '$lib/components/ui/dialog';
	import * as Field from '$lib/components/ui/field';
	import { Input } from '$lib/components/ui/input';
	import { Spinner } from '$lib/components/ui/spinner';
	import type { DataRoomCategory } from '$lib/data-room/model';
	import type { ListedCircle } from '$lib/data-room/schemas';
	import { dataRoomText } from '$lib/data-room/text';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { untrack } from 'svelte';
	import CircleCategories from './circle-categories.svelte';
	import CircleChannelField from './circle-channel-field.svelte';
	import CircleChannelSwitch from './circle-channel-switch.svelte';
	import { CircleDraft } from './circle-draft.svelte';
	import type { CompanyCirclesState } from './company-circles-state.svelte';

	let {
		circle,
		circles,
		categories,
		isOpen = $bindable(false)
	}: {
		circle?: ListedCircle;
		circles: CompanyCirclesState;
		categories: DataRoomCategory[];
		isOpen?: boolean;
	} = $props();

	const text = createPageText(dataRoomText);
	const fieldID = $props.id();
	const draft = untrack(() => new CircleDraft(circle, circles, text));
	const listedCircle = $derived(circles.listed?.find((candidate) => candidate.id === circle?.id));

	async function save(event: SubmitEvent): Promise<void> {
		event.preventDefault();
		if (await draft.save()) isOpen = false;
	}
</script>

<Dialog.Root bind:open={() => isOpen, (wanted) => { if (!draft.isSaving) isOpen = wanted; }}>
	<Dialog.Content class="max-h-[85vh] overflow-auto break-keep sm:max-w-md">
		<form class="grid min-w-0 gap-4" onsubmit={save}>
			<Dialog.Header>
				<Dialog.Title>{draft.isNew ? text.createCircle : text.editCircle}</Dialog.Title>
			</Dialog.Header>
			<Field.Field>
				<Field.Label for="{fieldID}-name">{text.circleName}</Field.Label>
				<Input id="{fieldID}-name" required bind:value={draft.name} disabled={draft.isDefault || draft.isSaving} />
				{#if draft.isDefault}<Field.Description>{text.defaultCircleNameKept}</Field.Description>{/if}
			</Field.Field>
			<Field.Field>
				<Field.Label for="{fieldID}-id">{text.circleID}</Field.Label>
				<Input
					id="{fieldID}-id"
					required
					pattern="[a-z][a-z0-9\-]*"
					placeholder="sales-team"
					bind:value={draft.id}
					disabled={!draft.isNew || draft.isSaving}
				/>
				<Field.Description>{text.circleIDDescription}</Field.Description>
			</Field.Field>
			{#if listedCircle}
				<CircleChannelSwitch circle={listedCircle} onChanged={() => circles.reload()} />
			{:else}
				<CircleChannelField description={text.circleChannelDescription} bind:isOn={draft.wantsChannel} isDisabled={draft.isSaving} />
			{/if}
			<CircleCategories {categories} bind:chosen={draft.readableCategories} isDisabled={draft.isSaving} />
			{#if draft.errorMessage}<Field.Error>{draft.errorMessage}</Field.Error>{/if}
			<Dialog.Footer class="flex-row justify-end">
				<Button type="button" variant="outline" disabled={draft.isSaving} onclick={() => (isOpen = false)}>{text.cancel}</Button>
				<Button type="submit" disabled={draft.isSaving}>{#if draft.isSaving}<Spinner data-icon="inline-start" />{/if}{text.save}</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
