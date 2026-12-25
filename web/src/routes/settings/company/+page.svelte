<script lang="ts">
	import SettingsSectionPage from '../settings-section-page.svelte';
	import { servesCompanies } from '$lib/supabase';
	import CompanyBasics from '../company-basics.svelte';
	import CompanyFields from '../company-fields.svelte';
</script>

<SettingsSectionPage section="company">
	<CompanyBasics />
	{#if servesCompanies()}
		<CompanyFields />
	{/if}
</SettingsSectionPage>
