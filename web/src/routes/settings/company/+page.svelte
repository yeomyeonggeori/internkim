<script lang="ts">
	import SettingsSectionPage from '../settings-section-page.svelte';
	import { servesCompanies } from '$lib/supabase';
	import CompanyProfileImage from '../company-profile-image.svelte';
	import CompanyBaseCurrency from '../company-base-currency.svelte';
	import CompanyFields from '../company-fields.svelte';
</script>

<SettingsSectionPage section="company">
	<CompanyProfileImage />
	<CompanyBaseCurrency />
	{#if servesCompanies()}
		<CompanyFields />
	{/if}
</SettingsSectionPage>
