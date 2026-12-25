<script lang="ts">
	import { servesCompanies } from '$lib/supabase';
	import ConnectedApps from '../connected-apps.svelte';
	import PersonalAccessTokens from '../personal-access-tokens.svelte';
	import SettingsSectionPage from '../settings-section-page.svelte';
	import SignInMethods from '../sign-in-methods.svelte';
</script>

<SettingsSectionPage section="security">
	<SignInMethods />
	<PersonalAccessTokens />
	{#if servesCompanies()}
		<ConnectedApps />
	{/if}
</SettingsSectionPage>
