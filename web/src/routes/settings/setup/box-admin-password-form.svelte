<script lang="ts">
	import { minimumAdminPasswordLength, type AdminPasswordStatus, type ConnectedBox } from '$lib/company/box';
	import { Button } from '$lib/components/ui/button';
	import * as Dialog from '$lib/components/ui/dialog';
	import * as Field from '$lib/components/ui/field';
	import { Input } from '$lib/components/ui/input';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { userFacingFailure } from '$lib/user-facing-failure';
	import { toast } from 'svelte-sonner';
	import { setBoxAdminPassword } from './box-admin-password-client';
	import { hostSetupText } from './text';

	let {
		box,
		onSent,
		onClose
	}: { box: ConnectedBox; onSent: (status: AdminPasswordStatus) => void; onClose: () => void } = $props();

	const text = createPageText(hostSetupText);
	const fieldID = $props.id();

	let password = $state('');
	let confirmation = $state('');
	let isSending = $state(false);
	let problem = $state('');

	function problemWith(typed: string, confirmed: string): string {
		if (typed.length < minimumAdminPasswordLength) return text.adminPasswordTooShort.replace('{count}', String(minimumAdminPasswordLength));
		if (typed !== confirmed) return text.adminPasswordMismatch;
		return '';
	}

	async function send(event: SubmitEvent) {
		event.preventDefault();
		problem = problemWith(password, confirmation);
		if (problem) return;
		isSending = true;
		try {
			onSent((await setBoxAdminPassword(box, password)).status);
			onClose();
		} catch (error) {
			toast.error(userFacingFailure('settings setup box admin password request failed', error, { failed: text.boxFailed }));
		} finally {
			isSending = false;
		}
	}
</script>

<form class="grid gap-4" onsubmit={send}>
	<Dialog.Header>
		<Dialog.Title>{text.adminPasswordChange}</Dialog.Title>
		<Dialog.Description>{text.adminPasswordLimits}</Dialog.Description>
	</Dialog.Header>
	<Field.Field>
		<Field.Label for="password-{fieldID}">{text.adminPassword}</Field.Label>
		<Input id="password-{fieldID}" type="password" bind:value={password} autocomplete="new-password" disabled={isSending} />
	</Field.Field>
	<Field.Field>
		<Field.Label for="confirmation-{fieldID}">{text.adminPasswordConfirm}</Field.Label>
		<Input id="confirmation-{fieldID}" type="password" bind:value={confirmation} autocomplete="new-password" disabled={isSending} />
	</Field.Field>
	{#if problem}<Field.Error>{problem}</Field.Error>{/if}
	<Dialog.Footer class="flex-row justify-end">
		<Button type="button" variant="outline" onclick={onClose} disabled={isSending}>{text.cancel}</Button>
		<Button type="submit" disabled={isSending}>{isSending ? text.adminPasswordApplying : text.adminPasswordApply}</Button>
	</Dialog.Footer>
</form>
