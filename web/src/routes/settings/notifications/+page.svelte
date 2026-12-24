<script lang="ts">
	import SettingsSectionPage from '../settings-section-page.svelte';
	import Notifications from '../notifications.svelte';
	import { settingsRole } from '../settings-role.svelte';

	const role = settingsRole();
</script>

<SettingsSectionPage section="notifications">
	<Notifications isAdmin={role.isAdmin} />
</SettingsSectionPage>
