<script lang="ts">
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import type { Snippet } from 'svelte';
	import SettingsPage from './settings-page.svelte';
	import type { SettingsSectionID } from './settings-sections';
	import { companySettingsText } from './text';

	let { section, children }: { section: SettingsSectionID; children: Snippet } = $props();

	const text = createPageText(companySettingsText);
</script>

<SettingsPage title={text.sections[section]} {children} />
