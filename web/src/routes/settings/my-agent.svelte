<script lang="ts">
	import PageNotice from '$lib/components/page-notice.svelte';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import { onMount } from 'svelte';
	import HowMyAgentTreatsMe from './how-my-agent-treats-me.svelte';
	import { MyAgentDocument } from './my-agent-document.svelte';
	import RegularReports from './regular-reports.svelte';
	import SettingsBlock from './settings-block.svelte';
	import SettingsNote from './settings-note.svelte';
	import { companySettingsText } from './text';

	const text = createPageText(companySettingsText);
	const agentDocument = new MyAgentDocument(text.persona);

	onMount(() => {
		void agentDocument.load();
		const resumeLoading = () => {
			if (!agentDocument.isFresh && document.visibilityState === 'visible') void agentDocument.load();
		};
		window.addEventListener('online', resumeLoading);
		window.addEventListener('focus', resumeLoading);
		document.addEventListener('visibilitychange', resumeLoading);
		return () => {
			window.removeEventListener('online', resumeLoading);
			window.removeEventListener('focus', resumeLoading);
			document.removeEventListener('visibilitychange', resumeLoading);
		};
	});
</script>

{#if agentDocument.loadError}
	<PageNotice
		icon={TriangleAlertIcon}
		title={agentDocument.loadError}
		action={{ run: () => agentDocument.load(), isRunning: agentDocument.isLoading }}
	/>
{/if}
{#if !agentDocument.hasLoaded && agentDocument.loadError}
	{#each [text.persona.userTitle, text.persona.reportsTitle] as title (title)}
		<SettingsBlock {title}><SettingsNote>{agentDocument.loadError}</SettingsNote></SettingsBlock>
	{/each}
{:else}
	{#if !agentDocument.hasLoaded}<p role="status" aria-busy="true" aria-label={text.persona.loading} class="sr-only"></p>{/if}
	<HowMyAgentTreatsMe {agentDocument} />
	<RegularReports {agentDocument} />
{/if}
