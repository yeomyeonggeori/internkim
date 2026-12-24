<script lang="ts">
	import { page } from '$app/state';
	import { taskRunDetailPathOf } from '$lib/app-shell';
	import { Button } from '$lib/components/ui/button';
	import * as Dialog from '$lib/components/ui/dialog';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import SettingsFold from '../settings/settings-fold.svelte';
	import { audienceOf, lastChangeOf, procedureTitleOf, proofOf, revisionTitleOf, tallyOf, versionOf } from './learned-skill-words';
	import type { LearnedSkillsState } from './learned-skills-state.svelte';
	import { learnedSkillsText } from './learned-skills-text';

	let { learned }: { learned: LearnedSkillsState } = $props();

	const text = createPageText(learnedSkillsText);
	const revisions = $derived([...(learned.history ?? [])].sort((first, second) => second.version - first.version));
	let panel = $state<HTMLElement | null>(null);

	function startAtTheTop(event: Event): void {
		event.preventDefault();
		panel?.focus();
	}
</script>

<Dialog.Root bind:open={() => learned.isShowingDetails && learned.selected !== undefined, (isOpen) => (learned.isShowingDetails = isOpen)}>
	<Dialog.Content
		bind:ref={panel}
		class="max-h-[85vh] overflow-auto break-keep wrap-anywhere sm:max-w-md"
		closeLabel={text.close}
		onOpenAutoFocus={startAtTheTop}
	>
		{#if learned.selected}
			{@const skill = learned.selected}
			<Dialog.Header>
				<Dialog.Title>{procedureTitleOf(skill)}</Dialog.Title>
				<Dialog.Description class="whitespace-pre-wrap">{skill.instruction}</Dialog.Description>
			</Dialog.Header>
			{#if skill.trials.length}
				<section aria-label={text.whyAdopted} class="grid gap-1 border-t pt-3.5">
					<h3 class="text-[13px] leading-4.5 text-muted-foreground">{text.whyAdopted}</h3>
					<p class="leading-5">{proofOf(skill.trials)}</p>
					<div class="grid gap-2 text-[13px] leading-4.5 text-muted-foreground">
						<p>{tallyOf(skill.trials)}</p>
						<ul class="grid gap-2">
							{#each skill.trials as trial (trial.taskID + trial.role)}
								<li class="grid gap-0.5">
									<p class="flex flex-wrap gap-x-2">
										<span class="font-medium text-foreground">{text.trialVerdicts[trial.verdict]}</span>
										<span>{text.trialRoles[trial.role]}</span>
										<a class="underline underline-offset-2 hover:text-foreground" href={taskRunDetailPathOf(page.url.pathname, trial.taskID)}>{text.openTask}</a>
									</p>
									{#if trial.reason}<p>{trial.reason}</p>{/if}
								</li>
							{/each}
						</ul>
						<p>{text.effectRehearsal} {text.effectCost}</p>
					</div>
				</section>
			{/if}
			<section aria-label={text.reason} class="grid gap-1 border-t pt-3.5">
				<h3 class="text-[13px] leading-4.5 text-muted-foreground">{text.reason}</h3>
				{#if skill.reason}<p class="leading-5">{skill.reason}</p>{/if}
				<p class="text-[13px] leading-4.5 text-muted-foreground">
					{[audienceOf(skill), versionOf(skill), lastChangeOf(skill)].filter(Boolean).join(' · ')}
				</p>
			</section>
			{#if !learned.history || revisions.length}
				<section aria-label={text.history} class="grid gap-1 border-t pt-3.5">
					<h3 class="text-[13px] leading-4.5 text-muted-foreground">{text.history}</h3>
					{#if learned.hasHistoryFailed}
						<p class="leading-5">{text.historyFailed}</p>
					{:else if !learned.history}
						<p role="status" aria-busy="true" aria-label={text.history} class="sr-only"></p>
						<div aria-hidden="true" class="flex h-5 items-center"><Skeleton class="h-3.5 w-48 max-w-full" /></div>
					{/if}
					{#if revisions.length}
						<div class="mt-1 divide-y overflow-hidden rounded-lg border">
							{#each revisions as revision, index (revision.id + revision.version)}
								<SettingsFold label={revisionTitleOf(revision, index === 0)}>
									<p class="px-4 py-3 text-[13px] leading-4.5 whitespace-pre-wrap text-muted-foreground">{revision.instruction}</p>
								</SettingsFold>
							{/each}
						</div>
					{/if}
				</section>
			{/if}
			<Dialog.Footer class="flex-row justify-end">
				<Button onclick={() => (learned.isShowingDetails = false)}>{text.close}</Button>
			</Dialog.Footer>
		{/if}
	</Dialog.Content>
</Dialog.Root>
