<script lang="ts">
	import SettingsSectionPage from '../settings-section-page.svelte';
	import ModelDataPolicySection from '../../admin/model-data-policy-section.svelte';
	import ModelRulesSection from '../../admin/model-rules-section.svelte';
</script>

<SettingsSectionPage section="data-protection">
	<ModelDataPolicySection />
	<ModelRulesSection />
</SettingsSectionPage>
