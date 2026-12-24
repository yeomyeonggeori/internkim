<script lang="ts">
	import { Badge } from '$lib/components/ui/badge';
	import { Button } from '$lib/components/ui/button';
	import * as Card from '$lib/components/ui/card';
	import * as Empty from '$lib/components/ui/empty';
	import { Separator } from '$lib/components/ui/separator';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import RefreshCwIcon from '@lucide/svelte/icons/refresh-cw';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import { onMount } from 'svelte';
	import PageNotice from '$lib/components/page-notice.svelte';
	import { userFacingFailure } from '$lib/user-facing-failure';
	import PendingRow from '../settings/pending-row.svelte';
	import { skillInventoryRead } from '../settings/settings-reads';
	import { skillRootsOf } from './skills-api';
	import { skillsText } from './skills-text';
	import { isSkillReadAccessDenied } from './skill-read-error';

	const text = createPageText(skillsText);
	const inventory = $derived(skillInventoryRead.value);
	let loadError = $state('');
	let isLoading = $state(false);

	const skillRoots = $derived(inventory ? skillRootsOf(inventory.skills) : []);

	async function load() {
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

	function countLabel(template: string, count: number): string {
		return template.replace('{count}', String(count));
	}

	onMount(load);
</script>

{#if loadError}<PageNotice icon={TriangleAlertIcon} title={loadError} />{/if}

<Card.Root>
	<Card.Header class="gap-3">
		<div class="flex flex-wrap items-center justify-between gap-2">
			<Card.Title>{text.title}</Card.Title>
			<div class="flex items-center gap-2">
				{#if inventory}
					<Badge variant="secondary">{countLabel(text.loadedCount, inventory.skills.length)}</Badge>
					{#if inventory.unavailableSkills.length > 0}
						<Badge variant="outline">{countLabel(text.unavailableCount, inventory.unavailableSkills.length)}</Badge>
					{/if}
				{:else if !loadError}
					<Skeleton aria-hidden="true" class="h-5 w-18" />
				{/if}
				<Button variant="outline" size="sm" disabled={isLoading} onclick={load}>
					<RefreshCwIcon data-icon="inline-start" />
					{text.refresh}
				</Button>
			</div>
		</div>
		<Card.Description>{text.description}</Card.Description>
	</Card.Header>
	<Card.Content class="flex flex-col gap-4">
		{#if !inventory && !loadError}
			<PendingRow label={text.title} class="px-3 py-2" />
		{:else if inventory && inventory.skills.length === 0 && inventory.unavailableSkills.length === 0}
			{#if !loadError}
				<Empty.Root>
					<Empty.Header><Empty.Title>{text.empty}</Empty.Title></Empty.Header>
				</Empty.Root>
			{/if}
		{:else if inventory}
			{#each skillRoots as skillRoot (skillRoot.path)}
				<div class="flex flex-col gap-2">
					<div class="flex flex-wrap items-baseline gap-2">
						<span class="text-xs text-muted-foreground">{text.rootLabel}</span>
						<code class="rounded-md bg-muted px-2 py-0.5 text-xs">{skillRoot.path}</code>
					</div>
					<ul class="grid gap-2">
						{#each skillRoot.skills as skill (skill.path)}
							<li class="rounded-lg border px-3 py-2">
								<div class="flex flex-wrap items-center gap-2">
									<span class="text-sm font-medium">{skill.name}</span>
									{#each skill.toolReferences as toolName (toolName)}
										<Badge variant="outline">{toolName}</Badge>
									{/each}
								</div>
								{#if skill.description}
									<p class="mt-1 text-sm text-muted-foreground">{skill.description}</p>
								{/if}
							</li>
						{/each}
					</ul>
				</div>
			{/each}

			{#if inventory.unavailableSkills.length > 0}
				<Separator />
				<div class="flex flex-col gap-2">
					<div class="flex items-center gap-2">
						<TriangleAlertIcon class="size-4 text-muted-foreground" />
						<span class="text-sm font-medium">{text.unavailableTitle}</span>
					</div>
					<p class="text-sm text-muted-foreground">{text.unavailableDescription}</p>
					<ul class="grid gap-2">
						{#each inventory.unavailableSkills as skill (skill.path)}
							<li class="rounded-lg border border-dashed px-3 py-2">
								<span class="text-sm font-medium">{skill.name}</span>
								{#if skill.missingEnvironmentVariables.length > 0}
									<p class="mt-1 text-xs text-muted-foreground">
										{text.missingEnvironment}: {skill.missingEnvironmentVariables.join(', ')}
									</p>
								{/if}
								{#if skill.missingAnyFilePaths.length > 0}
									<p class="mt-1 text-xs text-muted-foreground">
										{text.missingAnyFile}: {skill.missingAnyFilePaths.join(', ')}
									</p>
								{/if}
							</li>
						{/each}
					</ul>
				</div>
			{/if}
		{/if}
	</Card.Content>
</Card.Root>
