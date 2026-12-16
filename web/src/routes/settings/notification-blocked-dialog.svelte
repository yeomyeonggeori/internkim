<script lang="ts">
	import * as AlertDialog from '$lib/components/ui/alert-dialog';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import {
		canOpenNotificationSettings,
		openNotificationSettings
	} from '$lib/notifications/open-notification-settings';
	import { companySettingsText } from './text';

	let { open = $bindable(false) }: { open?: boolean } = $props();

	const text = createPageText(companySettingsText);
	const canOpenSettings = canOpenNotificationSettings();
	let didOpeningFail = $state(false);
	let isOpening = $state(false);

	const offersSettings = $derived(canOpenSettings && !didOpeningFail);

	const description = $derived.by(() => {
		if (!canOpenSettings) return text.notifyBlocked;
		return didOpeningFail ? text.notifyBlockedOnDevice : text.notifyBlockedAllowInSettings;
	});

	async function goToSettings() {
		isOpening = true;
		try {
			await openNotificationSettings();
		} catch (failure) {
			console.warn('notification settings did not open', { failure });
			didOpeningFail = true;
		} finally {
			isOpening = false;
		}
	}
</script>

<AlertDialog.Root bind:open>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>{text.notifyBlockedTitle}</AlertDialog.Title>
			<AlertDialog.Description>{description}</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel>{text.notifyBlockedClose}</AlertDialog.Cancel>
			{#if offersSettings}
				<AlertDialog.Action loading={isOpening} disabled={isOpening} onclick={goToSettings}>
					{text.notifyOpenSettings}
				</AlertDialog.Action>
			{/if}
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
