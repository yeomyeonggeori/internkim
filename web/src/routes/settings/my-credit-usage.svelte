<script lang="ts">
	import * as Card from '$lib/components/ui/card';
	import { Meter } from '$lib/components/ui/meter';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { billingText } from './billing-text';
	import { billingDay, filled } from './billing-format';
	import { myCredits } from './usage/my-credits.svelte';

	const text = createPageText(billingText);
	const loadedCredits = myCredits();

	const credits = $derived(loadedCredits.credits);

	const usedPercent = $derived(
		credits ? Math.min(100, Math.round((100 * credits.myCreditsUsed) / Math.max(credits.usageLimit, 1))) : 0
	);
</script>

{#if credits?.paidBy === 'subscription' || !loadedCredits.isLoaded}
	<Card.Root>
		<Card.Header>
			<Card.Title>{text.myUsage}</Card.Title>
			<Card.Description>{text.myUsageDescription}</Card.Description>
		</Card.Header>
		<Card.Content class="grid gap-2">
			{#if credits}
				<div class="flex justify-end text-sm tabular-nums text-muted-foreground">
					{filled(text.myUsagePercent, { percent: String(usedPercent) })}
				</div>
				<Meter value={usedPercent} max={100} aria-label={text.myUsage} />
			{:else}
				<p role="status" aria-busy="true" aria-label={text.myUsage} class="sr-only"></p>
				<div aria-hidden="true" class="flex h-5 items-center justify-end"><Skeleton class="h-3.5 w-14" /></div>
				<Skeleton aria-hidden="true" class="h-2 w-full rounded-full" />
			{/if}
		</Card.Content>
		<Card.Footer class="flex-col items-start gap-0.5 text-sm text-muted-foreground">
			{#if credits}
				<span>{filled(text.myUsageResets, { date: billingDay(credits.periodEndsAt, currentLocale.value) })}</span>
			{:else}
				<div aria-hidden="true" class="flex h-5 items-center"><Skeleton class="h-3.5 w-36" /></div>
			{/if}
		</Card.Footer>
	</Card.Root>
{/if}
