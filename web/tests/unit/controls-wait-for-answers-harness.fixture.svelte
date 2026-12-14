<script lang="ts">
	import * as Tooltip from '$lib/components/ui/tooltip';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import ShareLinks from '../../src/routes/data-room/share-links.svelte';
	import ScheduleList from '../../src/routes/memory/memory-schedule-list.svelte';
	import { memoryText } from '../../src/routes/memory/text';
	import Runs from '../../src/routes/runs/+page.svelte';
	import RunDetail from '../../src/routes/runs/[id]/+page.svelte';
	import Approvals from '../../src/routes/runs/approvals/+page.svelte';

	let { screen }: { screen: 'approvals' | 'runDetail' | 'schedules' | 'shareLinks' | 'runs' } = $props();
</script>

<Tooltip.Provider>
	{#if screen === 'approvals'}
		<Approvals />
	{:else if screen === 'runDetail'}
		<RunDetail />
	{:else if screen === 'schedules'}
		<ScheduleList text={createPageText(memoryText)} />
	{:else if screen === 'shareLinks'}
		<ShareLinks categories={[]} publicFieldCount={0} publicDocumentCount={0} />
	{:else}
		<Runs data={{ session: null, isAdmin: false }} />
	{/if}
</Tooltip.Provider>
