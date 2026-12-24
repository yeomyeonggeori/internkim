<script lang="ts">
	import { Meter } from '$lib/components/ui/meter';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { billingText } from './billing-text';
	import { billingDay, filled } from './billing-format';
	import SettingsBlock from './settings-block.svelte';
	import SettingsRow from './settings-row.svelte';
	import { myCredits } from './usage/my-credits.svelte';

	const text = createPageText(billingText);
	const loadedCredits = myCredits();

	const credits = $derived(loadedCredits.credits);

	const usedPercent = $derived(
		credits ? Math.min(100, Math.round((100 * credits.myCreditsUsed) / Math.max(credits.usageLimit, 1))) : 0
	);
</script>

{#if credits?.paidBy === 'subscription'}
	<SettingsBlock title={text.myUsage} description={text.myUsageDescription}>
		<SettingsRow
			title={filled(text.myUsagePercent, { percent: String(usedPercent) })}
			description={filled(text.myUsageResets, { date: billingDay(credits.periodEndsAt, currentLocale.value) })}
		>
			{#snippet below()}<Meter value={usedPercent} max={100} aria-label={text.myUsage} />{/snippet}
		</SettingsRow>
	</SettingsBlock>
{/if}
