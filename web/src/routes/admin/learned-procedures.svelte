<script lang="ts">
	import * as AlertDialog from '$lib/components/ui/alert-dialog';
	import { Badge } from '$lib/components/ui/badge';
	import { Button } from '$lib/components/ui/button';
	import * as DropdownMenu from '$lib/components/ui/dropdown-menu';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import EllipsisIcon from '@lucide/svelte/icons/ellipsis';
	import RefreshCwIcon from '@lucide/svelte/icons/refresh-cw';
	import SettingsBlock from '../settings/settings-block.svelte';
	import SettingsFold from '../settings/settings-fold.svelte';
	import SettingsNote from '../settings/settings-note.svelte';
	import SettingsRow from '../settings/settings-row.svelte';
	import { audienceOf, lastChangeOf, procedureTitleOf, whyNotInUse } from './learned-skill-words';
	import type { LearnedSkill } from './learned-skills-api';
	import type { LearnedSkillsState } from './learned-skills-state.svelte';
	import { learnedSkillsText } from './learned-skills-text';

	let { learned }: { learned: LearnedSkillsState } = $props();

	const text = createPageText(learnedSkillsText);

	function titled(template: string, skill: LearnedSkill | undefined): string {
		return template.replace('{title}', skill ? procedureTitleOf(skill) : '');
	}
</script>

{#snippet detailsButton(skill: LearnedSkill)}
	<Button variant="outline" aria-label={titled(text.detailsOf, skill)} onclick={() => void learned.showDetails(skill)}>{text.details}</Button>
{/snippet}

{#snippet moreMenu(skill: LearnedSkill)}
	<DropdownMenu.Root>
		<DropdownMenu.Trigger>
			{#snippet child({ props })}
				<Button {...props} variant="ghost" size="icon" disabled={learned.pendingID !== ''} aria-label={titled(text.more, skill)}>
					<EllipsisIcon />
				</Button>
			{/snippet}
		</DropdownMenu.Trigger>
		<DropdownMenu.Content align="end" class="min-w-44">
			{#if skill.state === 'offered'}
				<DropdownMenu.Item onSelect={() => void learned.change(skill.id, 'protect', !skill.protected)}>
					{skill.protected ? text.unlock : text.lock}
				</DropdownMenu.Item>
				<DropdownMenu.Item variant="destructive" onSelect={() => learned.askToRetire(skill)}>{text.retire}</DropdownMenu.Item>
			{:else}
				<DropdownMenu.Item onSelect={() => void learned.showDetails(skill)}>{text.details}</DropdownMenu.Item>
			{/if}
		</DropdownMenu.Content>
	</DropdownMenu.Root>
{/snippet}

<SettingsBlock title={text.procedures} description={text.proceduresDescription}>
	{#snippet tags()}
		{#if learned.inventory}
			<span class="text-base leading-6 text-muted-foreground">{text.procedureCount.replace('{count}', String(learned.inUse.length))}</span>
		{:else if !learned.hasReadFailed}
			<Skeleton aria-hidden="true" class="h-4 w-8" />
		{/if}
	{/snippet}
	{#snippet actions()}
		<Button variant="ghost" size="icon" aria-label={text.refresh} title={text.refresh} disabled={learned.isLoading} onclick={() => void learned.load()}>
			<RefreshCwIcon />
		</Button>
	{/snippet}
	{#if !learned.inventory && !learned.hasReadFailed}
		<SettingsRow title={text.procedures} isPending />
	{:else if learned.inventory?.invalidSkillCount}
		<div role="alert"><SettingsNote>{text.malformed}</SettingsNote></div>
	{:else if !learned.inventory?.skills.length && learned.hasReadFailed}
		<SettingsNote>{text.failed}</SettingsNote>
	{:else if !learned.inventory?.skills.length}
		<SettingsNote>{text.empty}</SettingsNote>
		<SettingsNote>{text.effectRehearsal} {text.effectCost}</SettingsNote>
	{/if}
	{#if learned.inUse.length}
		<div role="list" class="divide-y">
			{#each learned.inUse as skill (skill.id)}
				<SettingsRow title={procedureTitleOf(skill)} isListItem>
					{#snippet tags()}{#if skill.protected}<Badge variant="outline">{text.locked}</Badge>{/if}{/snippet}
					{#snippet details()}
						<p class="text-[13px] leading-4.5 text-pretty wrap-anywhere text-muted-foreground">
							{#if skill.reason}{text.reason}: {skill.reason}<br />{/if}{[audienceOf(skill), lastChangeOf(skill)].filter(Boolean).join(' · ')}
						</p>
					{/snippet}
					{#snippet control()}{@render detailsButton(skill)}{@render moreMenu(skill)}{/snippet}
				</SettingsRow>
			{/each}
		</div>
	{/if}
	{#if learned.notInUse.length}
		<SettingsFold label={text.notInUse.replace('{count}', String(learned.notInUse.length))}>
			<div role="list" class="divide-y text-muted-foreground">
				{#each learned.notInUse as skill (skill.id)}
					<SettingsRow title={procedureTitleOf(skill)} description={whyNotInUse(skill)} isListItem>
						{#snippet control()}
							<div class="flex items-center gap-2 text-foreground">
								{#if skill.state === 'retired'}
									<Button
										variant="outline"
										disabled={learned.pendingID !== ''}
										aria-label={titled(text.restoreNamed, skill)}
										onclick={() => void learned.change(skill.id, 'restore')}
									>
										{text.restore}
									</Button>
									{@render moreMenu(skill)}
								{:else}
									{@render detailsButton(skill)}
								{/if}
							</div>
						{/snippet}
					</SettingsRow>
				{/each}
			</div>
		</SettingsFold>
	{/if}
</SettingsBlock>

<AlertDialog.Root bind:open={learned.isConfirmingRetire}>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>{titled(text.retireTitle, learned.retireTarget)}</AlertDialog.Title>
			<AlertDialog.Description>{text.retireDescription}</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel>{text.cancel}</AlertDialog.Cancel>
			<AlertDialog.Action disabled={learned.pendingID !== ''} onclick={() => void learned.retire()}>{text.retire}</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
