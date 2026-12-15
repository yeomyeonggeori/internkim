<script lang="ts">
	import SettingsSectionPage from '../settings-section-page.svelte';
	import LearningSoulSection from '../../admin/learning-soul-section.svelte';
	import AgentIdentitySection from '../../admin/agent-identity-section.svelte';
	import LearnedSkillsSection from '../../admin/learned-skills-section.svelte';
	import ModelRulesSection from '../../admin/model-rules-section.svelte';
	import ModelDataPolicySection from '../../admin/model-data-policy-section.svelte';
</script>

<SettingsSectionPage section="agent">
	<AgentIdentitySection />
	<LearningSoulSection />
	<LearnedSkillsSection />
	<ModelRulesSection />
	<ModelDataPolicySection />
</SettingsSectionPage>
