<script lang="ts">
	import * as AlertDialog from '$lib/components/ui/alert-dialog';
	import { Button } from '$lib/components/ui/button';
	import * as Dialog from '$lib/components/ui/dialog';
	import * as Field from '$lib/components/ui/field';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { resetMemberPassword, type MemberInvitation } from '$lib/organization/invite-member';
	import { userFacingFailure } from '$lib/user-facing-failure';
	import { memberLabel, type CompanyMember } from './company-member';
	import { companySettingsText } from './text';

	let { member, isOpen = $bindable(false) }: { member: CompanyMember; isOpen?: boolean } = $props();

	const text = createPageText(companySettingsText);
	let isResetting = $state(false);
	let issued = $state<MemberInvitation>();
	let errorMessage = $state('');

	async function reset(): Promise<void> {
		isResetting = true;
		errorMessage = '';
		try {
			issued = await resetMemberPassword(member.id);
			isOpen = false;
		} catch (failure) {
			errorMessage = userFacingFailure('settings company members request failed', failure, { failed: text.resetPasswordFailed });
		} finally {
			isResetting = false;
		}
	}
</script>

<AlertDialog.Root bind:open={() => isOpen, (wanted) => { if (!isResetting) isOpen = wanted; }}>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>{text.resetPasswordTitle.replace('{name}', memberLabel(member))}</AlertDialog.Title>
			<AlertDialog.Description>{text.resetPasswordDescription}</AlertDialog.Description>
		</AlertDialog.Header>
		{#if errorMessage}<Field.Error>{errorMessage}</Field.Error>{/if}
		<AlertDialog.Footer>
			<AlertDialog.Cancel type="button" disabled={isResetting}>{text.cancel}</AlertDialog.Cancel>
			<AlertDialog.Action type="button" loading={isResetting} disabled={isResetting} onclick={reset}>
				{text.resetPasswordConfirm}
			</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>

<Dialog.Root bind:open={() => issued !== undefined, (wanted) => { if (!wanted) issued = undefined; }}>
	<Dialog.Content class="break-keep sm:max-w-md">
		<Dialog.Header>
			<Dialog.Title>{text.temporaryPasswordTitle}</Dialog.Title>
			<Dialog.Description>{text.temporaryPasswordDescription}</Dialog.Description>
		</Dialog.Header>
		{#if issued}
			<div class="grid gap-2">
				<p class="text-sm">{issued.email}</p>
				<p class="rounded-lg border bg-muted p-3 font-mono text-lg select-all">{issued.temporaryPassword}</p>
				<p class="text-xs text-muted-foreground">{text.temporaryPasswordHandOver}</p>
			</div>
		{/if}
		<Dialog.Footer class="flex-row justify-end">
			<Button onclick={() => (issued = undefined)}>{text.done}</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
