<script lang="ts">
	import { userFacingFailure } from '$lib/user-facing-failure';
	import { Button } from '$lib/components/ui/button';
	import * as Dialog from '$lib/components/ui/dialog';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import { inviteMemberToCompany, type MemberInvitation } from '$lib/organization/invite-member';
	import { organizationDirectoryText } from './text';
	import { createPageText } from '$lib/i18n/page-text.svelte';

	let {
		isOpen = $bindable(false),
		onInvited,
		placeholders,
		isFormExplained = true
	}: {
		isOpen?: boolean;
		onInvited: () => void | Promise<void>;
		placeholders?: { name: string; email: string };
		isFormExplained?: boolean;
	} = $props();

	const text = createPageText(organizationDirectoryText);
	const fieldID = $props.id();
	let email = $state('');
	let name = $state('');
	let isSaving = $state(false);
	let errorMessage = $state('');
	let invitation = $state<MemberInvitation | null>(null);

	async function invite(event: SubmitEvent) {
		event.preventDefault();
		isSaving = true;
		errorMessage = '';
		try {
			invitation = await inviteMemberToCompany(email, name);
			email = '';
			name = '';
			await onInvited();
		} catch (error) {
			errorMessage = userFacingFailure('organization invitation failed', error, { failed: text.inviteFailed });
		} finally {
			isSaving = false;
		}
	}

	function close() {
		isOpen = false;
		invitation = null;
		errorMessage = '';
	}
</script>

<Dialog.Root bind:open={isOpen} onOpenChange={(open) => !open && close()}>
	<Dialog.Content class="sm:max-w-md">
		<Dialog.Header>
			<Dialog.Title>{text.inviteMember}</Dialog.Title>
			{#if isFormExplained || invitation}<Dialog.Description>{text.inviteDescription}</Dialog.Description>{/if}
		</Dialog.Header>
		{#if invitation}
			<div class="grid gap-2">
				<p class="text-sm">{invitation.email}</p>
				<p class="rounded-lg border bg-muted p-3 font-mono text-lg select-all">{invitation.temporaryPassword}</p>
				<p class="text-xs text-muted-foreground">{text.inviteHandOver}</p>
				{#if !invitation.wasTheCompanyServerTold}
					<p class="text-xs text-destructive">{text.inviteCompanyServerUnreached}</p>
				{/if}
			</div>
			<Dialog.Footer>
				<Button onclick={close}>{text.done}</Button>
			</Dialog.Footer>
		{:else}
			<form class="grid gap-4" onsubmit={invite}>
				<div class="grid gap-1.5">
					<Label for="invite-name-{fieldID}">{text.inviteName}</Label>
					<Input
						id="invite-name-{fieldID}"
						autocomplete="off"
						placeholder={placeholders?.name}
						bind:value={name}
						disabled={isSaving}
					/>
				</div>
				<div class="grid gap-1.5">
					<Label for="invite-email-{fieldID}">{text.inviteEmail}</Label>
					<Input
						id="invite-email-{fieldID}"
						type="email"
						autocomplete="off"
						placeholder={placeholders?.email}
						bind:value={email}
						disabled={isSaving}
					/>
				</div>
				{#if errorMessage}
					<p class="text-sm text-destructive">{errorMessage}</p>
				{/if}
				<Dialog.Footer>
					<Button type="button" variant="outline" disabled={isSaving} onclick={close}>{text.cancel}</Button>
					<Button type="submit" disabled={isSaving || !email.trim() || !name.trim()}>{text.invite}</Button>
				</Dialog.Footer>
			</form>
		{/if}
	</Dialog.Content>
</Dialog.Root>
