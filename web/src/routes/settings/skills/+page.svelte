<script lang="ts">
	import SettingsSectionPage from '../settings-section-page.svelte';
	import { servesCompanies } from '$lib/supabase';
	import LearnedSkillsSection from '../../admin/learned-skills-section.svelte';
	import SkillsSection from '../../admin/skills-section.svelte';
</script>

<SettingsSectionPage section="skills">
	<LearnedSkillsSection />
	{#if servesCompanies()}
		<SkillsSection />
	{/if}
</SettingsSectionPage>
