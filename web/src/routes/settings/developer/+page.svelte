<script lang="ts">
	import SettingsSectionPage from '../settings-section-page.svelte';
	import { servesCompanies } from '$lib/supabase';
	import PersonalAccessTokens from '../personal-access-tokens.svelte';
	import ConnectedApps from '../connected-apps.svelte';
</script>

<SettingsSectionPage section="developer">
	<PersonalAccessTokens />
	{#if servesCompanies()}
		<ConnectedApps />
	{/if}
</SettingsSectionPage>
