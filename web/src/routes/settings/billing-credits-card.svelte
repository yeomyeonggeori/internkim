<script lang="ts">
	import { Meter } from '$lib/components/ui/meter';
	import type { CompanyCredits } from '$lib/company/credits';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { isInsideTauriPhoneShell } from '$lib/native-shell/shell';
	import { creditCount, filled } from './billing-format';
	import { billingText } from './billing-text';
	import BillingTopUpRow from './billing-top-up-row.svelte';
	import SettingsBlock from './settings-block.svelte';
	import SettingsNote from './settings-note.svelte';
	import SettingsRow from './settings-row.svelte';
	import { shortDay } from './short-day';

	let { credits }: { credits: CompanyCredits } = $props();

	const text = createPageText(billingText);
	const isInsideThePhoneApp = isInsideTauriPhoneShell();

	const periodGrant = $derived(Math.max((credits.billedSeats ?? 0) * credits.creditsPerSeat, credits.subscriptionCredits));
	const refill = $derived(
		credits.periodEndsAt ? filled(text.creditsRefill, { date: shortDay(credits.periodEndsAt, currentLocale.value) }) : ''
	);
</script>

<SettingsBlock title={text.companyCredits} description={text.companyCreditsDescription}>
	<SettingsRow title={text.subscriptionCredits} description={refill}>
		{#snippet control()}
			<span class="text-sm tabular-nums">
				{filled(text.creditsLeft, { credits: creditCount(credits.subscriptionCredits, currentLocale.value) })}
			</span>
		{/snippet}
		{#snippet below()}
			<Meter value={credits.subscriptionCredits} max={Math.max(periodGrant, 1)} aria-label={text.subscriptionCredits} />
		{/snippet}
	</SettingsRow>
	<SettingsRow title={text.permanentCredits} description={text.permanentCreditsDescription}>
		{#snippet control()}<span class="text-sm tabular-nums">{creditCount(credits.permanentCredits, currentLocale.value)}</span>{/snippet}
	</SettingsRow>
	{#if credits.subscriptionStore !== null}
		<SettingsNote>
			{credits.subscriptionStore === 'google_play' ? text.googlePlayCreditsElsewhere : text.appStoreCreditsElsewhere}
		</SettingsNote>
	{:else if !isInsideThePhoneApp}
		<BillingTopUpRow />
	{/if}
</SettingsBlock>
