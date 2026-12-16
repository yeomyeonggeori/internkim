<script lang="ts">
	import SettingsSectionPage from '../settings-section-page.svelte';
	import MyAgent from '../my-agent.svelte';
	import AgentVoice from '../agent-voice.svelte';
	import MyMessengerAccount from '../my-messenger-account.svelte';
</script>

<SettingsSectionPage section="my-agent">
	<MyAgent />
	<AgentVoice />
	<MyMessengerAccount />
</SettingsSectionPage>
