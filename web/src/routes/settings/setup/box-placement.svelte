<script lang="ts">
	import type { ConnectedBox } from '$lib/company/box';
	import { Button } from '$lib/components/ui/button';
	import * as Dialog from '$lib/components/ui/dialog';
	import * as Field from '$lib/components/ui/field';
	import { Input } from '$lib/components/ui/input';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { userFacingFailure } from '$lib/user-facing-failure';
	import { toast } from 'svelte-sonner';
	import SettingsRow from '../settings-row.svelte';
	import type { BoxList } from './box-list-state.svelte';
	import { placeBox } from './host-setup-client';
	import { hostSetupText } from './text';

	let { list, box }: { list: BoxList; box: ConnectedBox } = $props();

	const text = createPageText(hostSetupText);
	const siteFieldID = $props.id();
	let isDialogOpen = $state(false);
	let site = $state('');
	let isSaving = $state(false);

	function openDialog() {
		site = box.site;
		isDialogOpen = true;
	}

	async function save(event: SubmitEvent) {
		event.preventDefault();
		isSaving = true;
		try {
			list.show(await placeBox(box, { site }));
			isDialogOpen = false;
		} catch (error) {
			toast.error(userFacingFailure('settings setup box placement request failed', error, { failed: text.boxFailed }));
		} finally {
			isSaving = false;
		}
	}
</script>

<SettingsRow title={text.placement} description={box.site ? `${box.site} · ${text.siteDescription}` : text.siteDescription}>
	{#snippet control()}
		<Button variant="outline" aria-label={list.actionOn(box, text.placementChange)} onclick={openDialog}>{text.change}</Button>
	{/snippet}
</SettingsRow>

<Dialog.Root bind:open={isDialogOpen}>
	<Dialog.Content class="break-keep sm:max-w-md">
		<form class="grid gap-4" onsubmit={save}>
			<Dialog.Header><Dialog.Title>{text.placementChange}</Dialog.Title></Dialog.Header>
			<Field.Field>
				<Field.Label for={siteFieldID}>{text.placement}</Field.Label>
				<Input id={siteFieldID} bind:value={site} placeholder={text.siteExample} autocomplete="off" disabled={isSaving} />
			</Field.Field>
			<Dialog.Footer class="flex-row justify-end">
				<Button type="button" variant="outline" onclick={() => (isDialogOpen = false)}>{text.cancel}</Button>
				<Button type="submit" disabled={isSaving}>{isSaving ? text.savingPlacement : text.savePlacement}</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
