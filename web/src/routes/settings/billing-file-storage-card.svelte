<script lang="ts">
	import PageNotice from '$lib/components/page-notice.svelte';
	import type { CompanyFileStorage } from '$lib/company/file-storage-contract';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import BillingFileStorageRow from './billing-file-storage-row.svelte';
	import { billingText } from './billing-text';
	import SettingsBlock from './settings-block.svelte';
	import SettingsNote from './settings-note.svelte';
	import SettingsRow from './settings-row.svelte';

	let { storage, hasFailed }: { storage: CompanyFileStorage | undefined; hasFailed: boolean } = $props();

	const text = createPageText(billingText);
</script>

{#if hasFailed}<PageNotice icon={TriangleAlertIcon} title={text.fileStorageLoadFailed} />{/if}

<SettingsBlock title={text.fileStorage} description={text.fileStorageDescription}>
	{#if storage}<BillingFileStorageRow {storage} />
	{:else if hasFailed}<SettingsNote>{text.fileStorageLoadFailed}</SettingsNote>
	{:else}<SettingsRow title={text.fileStorage} isPending />{/if}
</SettingsBlock>
