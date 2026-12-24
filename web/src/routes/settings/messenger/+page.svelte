<script lang="ts">
	import SettingsSectionPage from '../settings-section-page.svelte';
	import MyMessengerAccount from '../my-messenger-account.svelte';
	import ArchivedChannels from '../archived-channels.svelte';
	import BlockedMembers from '../blocked-members.svelte';
</script>

<SettingsSectionPage section="messenger">
	<MyMessengerAccount />
	<ArchivedChannels />
	<BlockedMembers />
</SettingsSectionPage>
