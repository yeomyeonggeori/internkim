<script lang="ts">
	import * as AlertDialog from '$lib/components/ui/alert-dialog';
	import * as Field from '$lib/components/ui/field';
	import { Label } from '$lib/components/ui/label';
	import { Switch } from '$lib/components/ui/switch';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { removeMemberFromCompany } from '$lib/organization/invite-member';
	import { userFacingFailure } from '$lib/user-facing-failure';
	import { memberLabel, type CompanyMember } from './company-member';
	import { companySettingsText } from './text';

	let {
		member,
		isOpen = $bindable(false),
		onRemoved
	}: { member: CompanyMember; isOpen?: boolean; onRemoved: () => Promise<void> } = $props();

	const text = createPageText(companySettingsText);
	const fieldID = $props.id();
	let isPurging = $state(false);
	let isRemoving = $state(false);
	let errorMessage = $state('');

	async function remove(): Promise<void> {
		isRemoving = true;
		errorMessage = '';
		try {
			await removeMemberFromCompany(member.id, isPurging);
			isOpen = false;
			await onRemoved();
		} catch (failure) {
			errorMessage = userFacingFailure('settings company members request failed', failure, { failed: text.removeFailed });
		} finally {
			isRemoving = false;
		}
	}
</script>

<AlertDialog.Root bind:open={() => isOpen, (wanted) => { if (!isRemoving) isOpen = wanted; }}>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>{text.removeMemberTitle.replace('{name}', memberLabel(member))}</AlertDialog.Title>
			<AlertDialog.Description>{text.removeMemberDescription}</AlertDialog.Description>
		</AlertDialog.Header>
		<div class="flex items-start justify-between gap-4 rounded-lg border p-3">
			<div class="grid gap-1">
				<Label for="purge-{fieldID}">{text.purgeMember}</Label>
				<p class="text-xs text-muted-foreground">{text.purgeMemberDescription}</p>
			</div>
			<Switch id="purge-{fieldID}" bind:checked={isPurging} disabled={isRemoving} />
		</div>
		{#if errorMessage}<Field.Error>{errorMessage}</Field.Error>{/if}
		<AlertDialog.Footer>
			<AlertDialog.Cancel type="button" disabled={isRemoving}>{text.cancel}</AlertDialog.Cancel>
			<AlertDialog.Action type="button" variant="destructive" loading={isRemoving} disabled={isRemoving} onclick={remove}>
				{text.removeMember}
			</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
