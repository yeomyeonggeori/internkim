<script lang="ts">
	import { Button } from '$lib/components/ui/button';
	import * as Dialog from '$lib/components/ui/dialog';
	import * as Field from '$lib/components/ui/field';
	import { Spinner } from '$lib/components/ui/spinner';
	import * as ToggleGroup from '$lib/components/ui/toggle-group';
	import { circleName } from '$lib/data-room/model';
	import { dataRoomText } from '$lib/data-room/text';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { invokeTool } from '$lib/public-api-call';
	import { userFacingFailure } from '$lib/user-facing-failure';
	import { untrack } from 'svelte';
	import type { CompanyCirclesState } from './company-circles-state.svelte';
	import { memberLabel, type CompanyMember } from './company-member';

	let {
		member,
		circles,
		isOpen = $bindable(false)
	}: { member: CompanyMember; circles: CompanyCirclesState; isOpen?: boolean } = $props();

	const text = createPageText(dataRoomText);
	let chosen = $state(untrack(() => circles.circlesOf(member.id).map((circle) => circle.id)));
	let isSaving = $state(false);
	let errorMessage = $state('');

	async function save(event: SubmitEvent): Promise<void> {
		event.preventDefault();
		isSaving = true;
		errorMessage = '';
		try {
			await invokeTool('circle_member_update', { memberID: member.id, circleIDs: chosen });
			await circles.reload();
			isOpen = false;
		} catch (failure) {
			errorMessage = userFacingFailure('settings circles request failed', failure, { failed: text.saveFailed });
		} finally {
			isSaving = false;
		}
	}
</script>

<Dialog.Root bind:open={() => isOpen, (wanted) => { if (!isSaving) isOpen = wanted; }}>
	<Dialog.Content class="break-keep sm:max-w-md">
		<form class="grid gap-4" onsubmit={save}>
			<Dialog.Header>
				<Dialog.Title>{text.chooseCirclesOf.replace('{name}', memberLabel(member))}</Dialog.Title>
				<Dialog.Description>{text.chooseCirclesDescription}</Dialog.Description>
			</Dialog.Header>
			<ToggleGroup.Root
				type="multiple"
				variant="outline"
				spacing={1.5}
				aria-label={text.circles}
				bind:value={chosen}
				disabled={isSaving}
				class="flex-wrap justify-start"
			>
				{#each circles.listed ?? [] as circle (circle.id)}
					<ToggleGroup.Item value={circle.id}>{circleName(circle, currentLocale.value)}</ToggleGroup.Item>
				{:else}
					<p class="text-sm text-muted-foreground">{text.noCirclesYet}</p>
				{/each}
			</ToggleGroup.Root>
			{#if errorMessage}<Field.Error>{errorMessage}</Field.Error>{/if}
			<Dialog.Footer class="flex-row justify-end">
				<Button type="button" variant="outline" disabled={isSaving} onclick={() => (isOpen = false)}>{text.cancel}</Button>
				<Button type="submit" disabled={isSaving}>{#if isSaving}<Spinner data-icon="inline-start" />{/if}{text.save}</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
