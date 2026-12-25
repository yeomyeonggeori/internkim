<script lang="ts">
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import { Meter } from '$lib/components/ui/meter';
	import type { CompanyCredits } from '$lib/company/credits';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { creditCount, filled } from './billing-format';
	import { billingText } from './billing-text';
	import { BillingUsageLimitState } from './billing-usage-limit-state.svelte';
	import SettingsBlock from './settings-block.svelte';
	import SettingsRow from './settings-row.svelte';

	let { credits, onchange }: { credits: CompanyCredits; onchange: () => void } = $props();

	const text = createPageText(billingText);
	const fieldID = $props.id();
	const nearLimitShare = 0.8;
	const usageLimit = new BillingUsageLimitState(
		text,
		() => credits.usageLimit,
		() => onchange()
	);
</script>

<SettingsBlock title={text.memberUsage} description={text.memberUsageDescription}>
	<SettingsRow title={text.usageLimit} labelFor="limit-{fieldID}" isField>
		{#snippet control()}
			<Input id="limit-{fieldID}" type="number" min="1" bind:value={usageLimit.limit} disabled={usageLimit.isSaving} />
			<Button variant="outline" aria-label={text.saveUsageLimit} disabled={!usageLimit.canBeSaved} onclick={() => void usageLimit.save()}>
				{text.save}
			</Button>
		{/snippet}
	</SettingsRow>
	{#if credits.members.length > 0}
		<ul aria-label={text.memberUsage} class="grid grid-cols-[fit-content(40%)_minmax(0,1fr)_max-content] gap-x-4 divide-y">
			{#each credits.members as member (member.personID)}
				{@const isNearLimit = member.creditsUsed >= credits.usageLimit * nearLimitShare}
				<li class="col-span-full grid grid-cols-subgrid items-center px-4 py-3">
					<span class="min-w-16 text-sm font-medium break-keep wrap-anywhere">{member.name}</span>
					<Meter
						value={Math.min(member.creditsUsed, credits.usageLimit)}
						max={credits.usageLimit}
						aria-label={filled(text.memberUsageOf, { name: member.name })}
						class={isNearLimit ? '[--meter-background:var(--destructive)]' : ''}
					/>
					<span class={['text-right text-[13px] tabular-nums', isNearLimit ? 'text-destructive' : 'text-muted-foreground']}>
						{filled(text.memberUsed, {
							used: creditCount(member.creditsUsed, currentLocale.value),
							limit: creditCount(credits.usageLimit, currentLocale.value)
						})}
					</span>
				</li>
			{/each}
		</ul>
	{/if}
</SettingsBlock>
