<script lang="ts">
	import { appNavigation } from '$lib/components/app-navigation.svelte';
	import { Button } from '$lib/components/ui/button';
	import { confirmDelete } from '$lib/components/ui/confirm-delete-dialog';
	import { appShellText } from '$lib/i18n/app-shell-text';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { deleteOwnAccount } from '$lib/profile/delete-own-account';
	import { SignOutIcon } from '$lib/session-icons';
	import { userFacingFailure } from '$lib/user-facing-failure';
	import { toast } from 'svelte-sonner';
	import SettingsBlock from '../settings-block.svelte';
	import { ownProfileRead } from '../settings-reads';
	import SettingsRow from '../settings-row.svelte';
	import { myProfileText } from './text';

	const text = createPageText(myProfileText);
	const shellText = createPageText(appShellText);

	const email = $derived(ownProfileRead.value?.email ?? '');

	function requestLogOut() {
		confirmDelete({
			title: shellText.logOutConfirmTitle,
			description: shellText.logOutConfirmDescription,
			confirm: { text: shellText.logOut },
			cancel: { text: shellText.cancel },
			onConfirm: appNavigation.logOut
		});
	}

	function requestAccountDeletion() {
		confirmDelete({
			title: text.accountDeleteTitle,
			description: text.accountDeleteDescription,
			input: { confirmationText: email, placeholder: email },
			confirm: { text: text.accountDelete },
			cancel: { text: shellText.cancel },
			onConfirm: deleteAccount
		});
	}

	async function deleteAccount(): Promise<void> {
		try {
			const deletion = await deleteOwnAccount();
			if (deletion === 'lastMember') {
				toast.error(text.accountDeleteLastMember, { description: text.accountDeleteLastMemberDescription });
				return;
			}
			if (deletion === 'lastAdministrator') {
				toast.error(text.accountDeleteLastAdministrator, { description: text.accountDeleteLastAdministratorDescription });
				return;
			}
			await appNavigation.logOut();
		} catch (failure) {
			toast.error(userFacingFailure('the own account could not be deleted', failure, { failed: text.accountDeleteFailed }));
		}
	}
</script>

<SettingsBlock title={text.account}>
	<SettingsRow title={text.logOut} description={text.logOutEffect}>
		{#snippet control()}
			<Button type="button" variant="outline" onclick={requestLogOut}><SignOutIcon />{text.logOut}</Button>
		{/snippet}
	</SettingsRow>
	{#if email}
		<SettingsRow title={text.accountDelete} description={text.accountDeleteEffect}>
			{#snippet control()}
				<Button type="button" variant="outline" class="text-destructive hover:text-destructive" onclick={requestAccountDeletion}>
					{text.accountDelete}
				</Button>
			{/snippet}
		</SettingsRow>
	{/if}
</SettingsBlock>
