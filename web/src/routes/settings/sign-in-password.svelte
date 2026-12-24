<script lang="ts">
	import { page } from '$app/state';
	import { Button } from '$lib/components/ui/button';
	import * as Field from '$lib/components/ui/field';
	import { Input } from '$lib/components/ui/input';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { withReturnPath } from '$lib/return-path';
	import { changeOwnPassword, supabaseWebAuthSession, WrongPasswordError } from '$lib/supabase-session';
	import { userFacingFailure } from '$lib/user-facing-failure';
	import KeyRoundIcon from '@lucide/svelte/icons/key-round';
	import { onMount } from 'svelte';
	import { toast } from 'svelte-sonner';
	import SettingsRow from './settings-row.svelte';
	import { companySettingsText } from './text';

	const text = createPageText(companySettingsText);
	const resetByEmailURL = $derived(withReturnPath('/auth/claim', page.url.pathname));
	const fieldID = $props.id();

	let email = $state('');
	let currentPassword = $state('');
	let newPassword = $state('');
	let confirmedPassword = $state('');
	let isSaving = $state(false);
	let errorMessage = $state('');

	const isReady = $derived(
		currentPassword.length > 0 && newPassword.length > 0 && confirmedPassword.length > 0
	);

	onMount(async () => {
		email = (await supabaseWebAuthSession('')).email;
	});

	function forget() {
		currentPassword = '';
		newPassword = '';
		confirmedPassword = '';
	}

	async function change(event: SubmitEvent) {
		event.preventDefault();
		if (newPassword !== confirmedPassword) {
			errorMessage = text.passwordMismatch;
			return;
		}
		isSaving = true;
		errorMessage = '';
		try {
			await changeOwnPassword(currentPassword, newPassword);
			forget();
			toast.success(text.passwordChanged);
		} catch (error) {
			errorMessage = messageOf(error);
		} finally {
			isSaving = false;
		}
	}

	function messageOf(error: unknown): string {
		if (error instanceof WrongPasswordError) return text.currentPasswordWrong;
		return userFacingFailure('settings sign in password request failed', error, { failed: text.passwordChangeFailed });
	}
</script>

<SettingsRow icon={KeyRoundIcon} title={text.password} description={text.passwordDescription}>
	{#snippet below()}
		<form class="grid gap-3.5 py-1" onsubmit={change}>
			<input class="sr-only" type="text" autocomplete="username" value={email} readonly tabindex={-1} />
			<div class="grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-3">
				<Field.Field>
					<Field.Label for="current-password-{fieldID}">{text.currentPassword}</Field.Label>
					<Input
						id="current-password-{fieldID}"
						type="password"
						autocomplete="current-password"
						bind:value={currentPassword}
						disabled={isSaving}
					/>
				</Field.Field>
				<Field.Field>
					<Field.Label for="new-password-{fieldID}">{text.newPassword}</Field.Label>
					<Input
						id="new-password-{fieldID}"
						type="password"
						autocomplete="new-password"
						bind:value={newPassword}
						disabled={isSaving}
					/>
				</Field.Field>
				<Field.Field>
					<Field.Label for="confirm-password-{fieldID}">{text.confirmNewPassword}</Field.Label>
					<Input
						id="confirm-password-{fieldID}"
						type="password"
						autocomplete="new-password"
						bind:value={confirmedPassword}
						disabled={isSaving}
					/>
				</Field.Field>
			</div>
			{#if errorMessage}<Field.Error>{errorMessage}</Field.Error>{/if}
			<div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5">
				<p class="text-[13px] leading-4.5 text-muted-foreground">
					{text.forgotCurrentPassword}
					<a class="text-foreground underline underline-offset-3" href={resetByEmailURL}>{text.resetPasswordByEmail}</a>
				</p>
				<Button type="submit" class="ml-auto" disabled={isSaving || !isReady}>{text.changePassword}</Button>
			</div>
		</form>
	{/snippet}
</SettingsRow>
