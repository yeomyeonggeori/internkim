<script lang="ts">
	import SettingsSectionPage from '../settings-section-page.svelte';
	import MyAccount from './my-account.svelte';
	import MyProfile from './my-profile.svelte';
</script>

<SettingsSectionPage section="profile">
	<MyProfile />
	<MyAccount />
</SettingsSectionPage>
