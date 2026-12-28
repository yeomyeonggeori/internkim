<script lang="ts">
	import PageNotice from '$lib/components/page-notice.svelte';
	import { Badge } from '$lib/components/ui/badge';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import MonitorIcon from '@lucide/svelte/icons/monitor';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import { onMount } from 'svelte';
	import SettingsNote from '../settings-note.svelte';
	import SettingsRow from '../settings-row.svelte';
	import BoxCompanyKey from './box-company-key.svelte';
	import type { BoxList } from './box-list-state.svelte';
	import { exactMoment } from './box-moment';
	import CloudKimOffer from './cloud-kim-offer.svelte';
	import ConnectedBox from './connected-box.svelte';
	import { followHandedCodes } from './follow-handed-codes';
	import { hostSetupText } from './text';

	let { list, isFirstStart }: { list: BoxList; isFirstStart: boolean } = $props();

	const text = createPageText(hostSetupText);
	const newestBackupAt = $derived(list.boxes.newestBackupAt);
	const pendingRows = $derived(isFirstStart ? [] : [text.placement, text.wifi, text.adminPasswordTitle, text.companyKeyTitle]);

	onMount(() => list.keepFresh());
	onMount(() => followHandedCodes(list));
</script>

{#if list.loadError}<PageNotice icon={TriangleAlertIcon} title={list.loadError} />{/if}

{#if list.isPending}
	<SettingsRow icon={MonitorIcon} title={text.foundBox} isPending />
	{#each pendingRows as title (title)}<SettingsRow {title} isPending />{/each}
{:else if !list.hasRead}
	<SettingsNote>{list.loadError}</SettingsNote>
{:else}
	{#each list.boxes.boxes as box (box.publicKey)}<ConnectedBox {list} {box} />{/each}
	{#if list.isServed}
		<BoxCompanyKey {list} />
		{#if list.step === 'givingModelKey'}
			<SettingsNote><span role="status">{text.boxClaimed}</span></SettingsNote>
		{:else if !list.isEveryBoxReady}
			<SettingsNote><span role="status">{text.boxConnected}</span></SettingsNote>
		{/if}
		{#if list.hasSeveralBoxes}
			<SettingsNote>{newestBackupAt ? text.newestBackup.replace('{when}', exactMoment(newestBackupAt)) : text.noBackupYet}</SettingsNote>
		{/if}
	{:else}
		<SettingsRow icon={MonitorIcon} title={text.foundBox} description={text.connectToStart}>
			{#snippet tags()}<Badge variant="secondary">{text.notConnectedBadge}</Badge>{/snippet}
		</SettingsRow>
	{/if}
	{#if list.boxes.offersCloudKim}<CloudKimOffer {list} />{/if}
{/if}
