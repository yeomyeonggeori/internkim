<script lang="ts">
	import * as Card from '$lib/components/ui/card';
	import { Meter } from '$lib/components/ui/meter';
	import { fillOf, type CompanyFileStorage } from '$lib/company/file-storage-contract';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { billingText } from './billing-text';
	import { filled, storageDay, storageSize } from './billing-format';

	let { storage }: { storage: CompanyFileStorage } = $props();

	const text = createPageText(billingText);
	const fill = $derived(fillOf(storage));
	const used = $derived(storageSize(storage.keptBytes, currentLocale.value));
	const capacity = $derived(storage.capacityBytes ?? 0);
	const hasEnded = $derived(storage.keptUntil !== '');
	const usage = $derived.by(() => {
		if (fill === 'unlimited') return filled(text.fileStorageUsedUnlimited, { used });
		if (fill === 'without-subscription') return filled(text.fileStorageUsedAlone, { used });
		return filled(text.fileStorageUsed, { used, capacity: storageSize(capacity, currentLocale.value) });
	});
	const warning = $derived.by(() => {
		if (hasEnded) {
			const day = (moment: string) => storageDay(moment, currentLocale.value);
			return filled(text.fileStorageEnded, { ended: day(storage.subscriptionEndedAt), until: day(storage.keptUntil) });
		}
		if (fill === 'without-subscription') return text.fileStorageWithoutSubscription;
		if (fill === 'full') return text.fileStorageFull;
		if (fill === 'nearly-full') return text.fileStorageNearlyFull;
		return '';
	});
</script>

<Card.Root>
	<Card.Header>
		<Card.Title>{text.fileStorage}</Card.Title>
		<Card.Description>{text.fileStorageDescription}</Card.Description>
	</Card.Header>
	<Card.Content class="grid gap-2">
		<div class="flex items-baseline justify-between gap-2 text-sm">
			<span class="font-medium">{text.fileStorageKept}</span>
			<span class="text-muted-foreground tabular-nums">{usage}</span>
		</div>
		{#if capacity > 0}
			<Meter value={Math.min(storage.keptBytes, capacity)} max={capacity} aria-label={text.fileStorageKept} />
		{/if}
		{#if warning}
			<p class={['text-sm', hasEnded || fill === 'full' ? 'text-destructive' : 'text-muted-foreground']}>{warning}</p>
		{/if}
	</Card.Content>
	{#if storage.countedAt}
		<Card.Footer class="text-sm text-muted-foreground">
			{filled(text.fileStorageCounted, { date: storageDay(storage.countedAt, currentLocale.value) })}
		</Card.Footer>
	{/if}
</Card.Root>
