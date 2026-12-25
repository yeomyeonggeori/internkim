<script lang="ts">
	import SettingsSectionPage from '../settings-section-page.svelte';
	import MyCreditUsage from '../my-credit-usage.svelte';
	import MyAgent from '../my-agent.svelte';
	import AgentVoice from '../agent-voice.svelte';
	import DesktopControl from '../desktop-control.svelte';
</script>

<SettingsSectionPage section="my-agent">
	<MyCreditUsage />
	<MyAgent />
	<AgentVoice />
	<DesktopControl />
</SettingsSectionPage>
