<script lang="ts">
	import { page } from '$app/state';
	import { Button } from '$lib/components/ui/button';
	import { subscriptionCheckoutURL } from '$lib/company/credits';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { openPageOutsideTheAppInNewTab } from '$lib/native-shell/external-links';
	import { isInsideTauriPhoneShell } from '$lib/native-shell/shell';
	import { userFacingFailure } from '$lib/user-facing-failure';
	import SettingsNote from '../settings-note.svelte';
	import SettingsRow from '../settings-row.svelte';
	import RowLine from './row-line.svelte';
	import { hostSetupText } from './text';

	const text = createPageText(hostSetupText);
	const isReturningFromCheckout = page.url.searchParams.get('subscription') === 'started';
	const isInsideThePhoneApp = isInsideTauriPhoneShell();
	let isOpeningCheckout = $state(false);
	let errorMessage = $state('');

	async function subscribe() {
		isOpeningCheckout = true;
		errorMessage = '';
		try {
			if ((await openPageOutsideTheAppInNewTab(subscriptionCheckoutURL(page.url.pathname))) === 'blocked') errorMessage = text.subscribeFailed;
		} catch (error) {
			errorMessage = userFacingFailure('settings setup subscribe instead request failed', error, { failed: text.subscribeFailed });
		} finally {
			isOpeningCheckout = false;
		}
	}
</script>

{#snippet subscribeButton()}
	<Button onclick={() => void subscribe()} disabled={isOpeningCheckout}>{isOpeningCheckout ? text.subscribing : text.subscribe}</Button>
{/snippet}

{#if !isInsideThePhoneApp}
	<SettingsRow
		title={text.subscribe}
		description={isReturningFromCheckout ? text.confirmingSubscription : text.subscribeDescription}
		control={isReturningFromCheckout ? undefined : subscribeButton}
	>
		{#snippet details()}
			{#if errorMessage}<RowLine role="alert">{errorMessage}</RowLine>{/if}
		{/snippet}
	</SettingsRow>
	<SettingsNote>{text.orUseOwnModelKey}</SettingsNote>
{/if}
