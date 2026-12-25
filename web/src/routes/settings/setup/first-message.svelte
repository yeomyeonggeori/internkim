<script lang="ts">
	import { goto } from '$app/navigation';
	import { companyPathOf } from '$lib/company-path';
	import { ensureAgentConversation } from '$lib/components/channel/channel-api';
	import { Button } from '$lib/components/ui/button';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { toast } from 'svelte-sonner';
	import SettingsBlock from '../settings-block.svelte';
	import { hostSetupStatusRead } from '../settings-reads';
	import SettingsRow from '../settings-row.svelte';
	import { stepHeading } from './step-heading';
	import { hostSetupText } from './text';

	let { step }: { step?: number } = $props();

	const text = createPageText(hostSetupText);
	const companySlug = $derived(hostSetupStatusRead.value?.company.slug);
	let isOpeningMessenger = $state(false);

	async function openMessenger() {
		if (!companySlug) return;
		isOpeningMessenger = true;
		try {
			const channelID = await ensureAgentConversation();
			await goto(`${companyPathOf(companySlug, '/messenger')}?channel=${encodeURIComponent(channelID)}`);
		} catch {
			toast.error(text.unavailable);
		} finally {
			isOpeningMessenger = false;
		}
	}
</script>

<SettingsBlock title={stepHeading(text.firstConversation, step)}>
	<SettingsRow title={text.tryIt} description={text.firstMessage}>
		{#snippet control()}
			<Button variant="outline" onclick={() => void openMessenger()} disabled={!companySlug || isOpeningMessenger}>{text.openMessenger}</Button>
		{/snippet}
	</SettingsRow>
</SettingsBlock>
