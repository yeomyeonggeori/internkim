<script lang="ts">
	import { appSectionIcons, isAppSection } from '$lib/components/app-section-icons';
	import PageNotice from '$lib/components/page-notice.svelte';
	import { Badge } from '$lib/components/ui/badge';
	import { Button } from '$lib/components/ui/button';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { userFacingFailure } from '$lib/user-facing-failure';
	import FileTextIcon from '@lucide/svelte/icons/file-text';
	import RefreshCwIcon from '@lucide/svelte/icons/refresh-cw';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import { onMount, type Component } from 'svelte';
	import SettingsBlock from '../settings/settings-block.svelte';
	import SettingsFold from '../settings/settings-fold.svelte';
	import SettingsNote from '../settings/settings-note.svelte';
	import { skillInventoryRead } from '../settings/settings-reads';
	import SettingsRow from '../settings/settings-row.svelte';
	import { isSkillReadAccessDenied } from './skill-read-error';
	import { skillRootsOf } from './skills-api';
	import { skillsText } from './skills-text';

	const text = createPageText(skillsText);
	const inventory = $derived(skillInventoryRead.value);
	const skillRoots = $derived(inventory ? skillRootsOf(inventory.skills) : []);
	const skillCount = $derived(inventory ? inventory.skills.length + inventory.unavailableSkills.length : 0);
	let loadError = $state('');
	let isLoading = $state(false);

	function iconOf(skillName: string): Component {
		return isAppSection(skillName) ? appSectionIcons[skillName] : FileTextIcon;
	}

	async function load(): Promise<void> {
		isLoading = true;
		loadError = '';
		try {
			await skillInventoryRead.refresh();
		} catch (error) {
			if (isSkillReadAccessDenied(error)) skillInventoryRead.forget();
			loadError = userFacingFailure('the skill inventory could not be read', error, { failed: text.loadError });
		} finally {
			isLoading = false;
		}
	}

	onMount(load);
</script>

{#if loadError}<PageNotice icon={TriangleAlertIcon} title={loadError} />{/if}

{#snippet missing(label: string, wanted: string[])}
	{#if wanted.length}
		<p class="text-[13px] leading-4.5 wrap-anywhere text-muted-foreground">{label}: {wanted.join(', ')}</p>
	{/if}
{/snippet}

<SettingsBlock title={text.title} description={text.description}>
	{#snippet tags()}
		{#if inventory}<span class="text-base leading-6 text-muted-foreground">{text.count.replace('{count}', String(skillCount))}</span>
		{:else if !loadError}<Skeleton aria-hidden="true" class="h-4 w-8" />{/if}
	{/snippet}
	{#snippet actions()}
		<Button variant="outline" disabled={isLoading} onclick={load}>
			<RefreshCwIcon />{text.refresh}
		</Button>
	{/snippet}
	{#if !inventory && !loadError}
		<SettingsRow icon={FileTextIcon} title={text.title} isPending />
	{:else if skillCount === 0}
		<SettingsNote>{loadError || text.empty}</SettingsNote>
	{:else if inventory}
		<div role="list" class="divide-y">
			{#each inventory.skills as skill (skill.path)}
				<SettingsRow icon={iconOf(skill.name)} title={skill.name} description={skill.description} isListItem />
			{/each}
			{#each inventory.unavailableSkills as skill (skill.path)}
				<SettingsRow icon={iconOf(skill.name)} title={skill.name} description={text.unavailableDescription} isListItem>
					{#snippet tags()}<Badge variant="destructive">{text.unavailable}</Badge>{/snippet}
					{#snippet details()}
						{@render missing(text.missingEnvironment, skill.missingEnvironmentVariables)}
						{@render missing(text.missingAnyFile, skill.missingAnyFilePaths)}
					{/snippet}
				</SettingsRow>
			{/each}
		</div>
		{#if skillRoots.length}
			<SettingsFold label={text.rootsAndTools}>
				{#each skillRoots as skillRoot (skillRoot.path)}
					<div class="grid gap-2 px-4 py-3 text-[13px] leading-4.5 wrap-anywhere text-muted-foreground">
						<p>{text.rootLabel}: <code class="text-xs">{skillRoot.path}</code></p>
						<ul class="grid gap-1">
							{#each skillRoot.skills as skill (skill.path)}
								<li>{skill.name}: {skill.toolReferences.join(', ') || text.noTools}</li>
							{/each}
						</ul>
					</div>
				{/each}
			</SettingsFold>
		{/if}
	{/if}
</SettingsBlock>
