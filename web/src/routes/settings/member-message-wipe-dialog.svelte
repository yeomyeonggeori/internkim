<script lang="ts">
	import * as AlertDialog from '$lib/components/ui/alert-dialog';
	import * as Field from '$lib/components/ui/field';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { wipeMemberMessages } from '$lib/organization/invite-member';
	import { userFacingFailure } from '$lib/user-facing-failure';
	import { toast } from 'svelte-sonner';
	import { memberLabel, type CompanyMember } from './company-member';
	import { companySettingsText } from './text';

	let { member, isOpen = $bindable(false) }: { member: CompanyMember; isOpen?: boolean } = $props();

	const text = createPageText(companySettingsText);
	let isWiping = $state(false);
	let errorMessage = $state('');

	async function wipe(): Promise<void> {
		isWiping = true;
		errorMessage = '';
		try {
			const wiped = await wipeMemberMessages(member.id);
			isOpen = false;
			toast.success(text.wipeMessagesDone.replace('{count}', String(wiped.deletedCount)));
		} catch (failure) {
			errorMessage = userFacingFailure('settings company members request failed', failure, { failed: text.wipeMessagesFailed });
		} finally {
			isWiping = false;
		}
	}
</script>

<AlertDialog.Root bind:open={() => isOpen, (wanted) => { if (!isWiping) isOpen = wanted; }}>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>{text.wipeMessagesTitle.replace('{name}', memberLabel(member))}</AlertDialog.Title>
			<AlertDialog.Description>{text.wipeMessagesDescription}</AlertDialog.Description>
		</AlertDialog.Header>
		{#if errorMessage}<Field.Error>{errorMessage}</Field.Error>{/if}
		<AlertDialog.Footer>
			<AlertDialog.Cancel type="button" disabled={isWiping}>{text.cancel}</AlertDialog.Cancel>
			<AlertDialog.Action type="button" variant="destructive" loading={isWiping} disabled={isWiping} onclick={wipe}>
				{text.wipeMessagesConfirm}
			</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
