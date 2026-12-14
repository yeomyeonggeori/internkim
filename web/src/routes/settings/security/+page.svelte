<script lang="ts">
	import SettingsSectionPage from '../settings-section-page.svelte';
	import { servesCompanies } from '$lib/supabase';
	import SignInPasskeys from '../sign-in-passkeys.svelte';
	import SignInPassword from '../sign-in-password.svelte';
</script>

<SettingsSectionPage section="security">
	<SignInPasskeys />
	{#if servesCompanies()}
		<SignInPassword />
	{/if}
</SettingsSectionPage>
