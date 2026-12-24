<script lang="ts">
	import { Meter } from '$lib/components/ui/meter';
	import { fillOf, type CompanyFileStorage } from '$lib/company/file-storage-contract';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { filled, storageSize } from './billing-format';
	import { billingText } from './billing-text';
	import SettingsNote from './settings-note.svelte';
	import SettingsRow from './settings-row.svelte';
	import { shortDay } from './short-day';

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
	const counted = $derived(storage.countedAt ? filled(text.fileStorageCounted, { date: dayOf(storage.countedAt) }) : '');
	const warning = $derived.by(() => {
		if (hasEnded) return filled(text.fileStorageEnded, { ended: dayOf(storage.subscriptionEndedAt), until: dayOf(storage.keptUntil) });
		if (fill === 'without-subscription') return text.fileStorageWithoutSubscription;
		if (fill === 'full') return text.fileStorageFull;
		if (fill === 'nearly-full') return text.fileStorageNearlyFull;
		return '';
	});

	function dayOf(moment: string): string {
		return moment ? shortDay(moment, currentLocale.value) : '';
	}
</script>

{#snippet amount()}<span class="text-sm tabular-nums">{usage}</span>{/snippet}

{#snippet level()}<Meter value={Math.min(storage.keptBytes, capacity)} max={capacity} aria-label={text.fileStorageKept} />{/snippet}

<SettingsRow title={text.fileStorageKept} description={counted} control={amount} below={capacity > 0 ? level : undefined} />
{#if warning}
	<SettingsNote><span class={hasEnded || fill === 'full' ? 'text-destructive' : ''}>{warning}</span></SettingsNote>
{/if}
