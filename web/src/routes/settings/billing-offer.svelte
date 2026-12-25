<script lang="ts">
	import { Button } from '$lib/components/ui/button';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { isInsideTauriPhoneShell } from '$lib/native-shell/shell';
	import { creditCount, filled } from './billing-format';
	import { BillingPlanState } from './billing-plan-state.svelte';
	import { billingText } from './billing-text';
	import SettingsBlock from './settings-block.svelte';
	import SettingsNote from './settings-note.svelte';
	import SettingsRow from './settings-row.svelte';

	let { creditsPerSeat, isPaidWithTheKey }: { creditsPerSeat: number; isPaidWithTheKey: boolean } = $props();

	const text = createPageText(billingText);
	const plan = new BillingPlanState(text);
	const isInsideThePhoneApp = isInsideTauriPhoneShell();
</script>

<SettingsBlock title={text.subscription}>
	{#if isInsideThePhoneApp}
		<SettingsNote>{text.planUnchangeableInTheApp}</SettingsNote>
	{:else}
		<SettingsRow
			title={filled(text.subscriptionOffer, { credits: creditCount(creditsPerSeat, currentLocale.value) })}
			description={plan.isOpeningCheckout ? text.subscribing : text.subscriptionOfferPartway}
		>
			{#snippet control()}
				<Button variant={isPaidWithTheKey ? 'outline' : 'default'} disabled={plan.isOpeningCheckout} onclick={() => void plan.subscribe()}>
					{text.subscribe}
				</Button>
			{/snippet}
		</SettingsRow>
	{/if}
	{#if !isPaidWithTheKey}
		<SettingsRow title={text.companyKeyOffer} description={text.companyKeyOfferPlace}>
			{#snippet control()}<Button variant="outline" href="/settings/host">{text.companyKeyChange}</Button>{/snippet}
		</SettingsRow>
	{/if}
</SettingsBlock>
