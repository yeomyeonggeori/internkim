<script lang="ts">
	import SettingsSectionPage from '../settings-section-page.svelte';
	import { servesCompanies } from '$lib/supabase';
	import CompanyMembers from '../company-members.svelte';
	import Circles from '../circles.svelte';
	import CompanyFields from '../company-fields.svelte';
</script>

<SettingsSectionPage section="members">
	<CompanyMembers />
	{#if servesCompanies()}
		<Circles />
		<CompanyFields />
	{/if}
</SettingsSectionPage>
