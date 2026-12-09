<script lang="ts">
	import ArrowUpIcon from '@lucide/svelte/icons/arrow-up';
	import { Button } from '$lib/components/ui/button';
	import { Kbd, KbdGroup } from '$lib/components/ui/kbd';
	import { Spinner } from '$lib/components/ui/spinner';
	import TaskQuickAddOutcomes from './task-quick-add-outcomes.svelte';
	import type { TaskQuickCreateController } from './task-quick-create-controller.svelte';
	import { taskText } from './text';
	import type { PageText } from '$lib/i18n/page-text.svelte';

	type TaskPageText = PageText<typeof taskText>;

	type Props = {
		quickTask: TaskQuickCreateController;
		hasMembers: boolean;
		text: TaskPageText['task'];
		textareaElement: HTMLTextAreaElement | null;
		submitButtonElement: HTMLElement | null;
	};

	let {
		quickTask,
		hasMembers,
		text,
		textareaElement = $bindable(null),
		submitButtonElement = $bindable(null)
	}: Props = $props();

	let canSubmit = $derived(hasMembers && !quickTask.isAdding && quickTask.note.trim() !== '');
	let submitLabel = $derived(quickTask.isAdding ? text.quickAddAdding : text.quickAddSubmit);
	const isApplePlatform =
		typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent);
	const submitModifierKey = isApplePlatform ? '⌘' : 'Ctrl';

	function submitOnModifierEnter(event: KeyboardEvent): void {
		if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey) || !canSubmit) return;
		event.preventDefault();
		void quickTask.addFromNote();
	}
</script>

<h2 id="task-quick-add-title" class="sr-only">{text.quickAddTitle}</h2>

{#if quickTask.failure}
	<div role="alert" class="rounded-2xl border border-destructive/30 bg-popover/95 px-4 py-3 text-xs text-destructive shadow-xl backdrop-blur-xl">
		<p class="font-medium">{text.quickAddFailure}</p>
		<p class="mt-0.5 break-words opacity-80">{quickTask.failure}</p>
	</div>
{/if}

{#if quickTask.outcomes}
	<div class="rounded-2xl border border-border/70 bg-popover/95 px-4 py-2.5 shadow-xl backdrop-blur-xl">
		<TaskQuickAddOutcomes outcomes={quickTask.outcomes} {text} />
	</div>
{/if}

<div class="flex flex-col overflow-hidden rounded-[22px] border border-border bg-popover/95 text-popover-foreground shadow-[0_20px_50px_-12px_rgba(0,0,0,0.45)] backdrop-blur-xl transition-colors focus-within:border-foreground/30 dark:border-foreground/15 dark:shadow-[0_24px_60px_-12px_rgba(0,0,0,0.75)]">
	<div class="px-4 pt-4 pb-2 sm:px-5 sm:pt-4">
		<textarea
			bind:this={textareaElement}
			rows={2}
			class="field-sizing-content max-h-44 min-h-[48px] w-full resize-none border-0 bg-transparent text-base leading-relaxed text-foreground outline-none placeholder:text-muted-foreground/60 sm:min-h-[54px] sm:text-[15px]"
			placeholder={text.quickAddPlaceholder}
			bind:value={quickTask.note}
			onkeydown={submitOnModifierEnter}
		></textarea>
	</div>

	<div class="flex items-center justify-end gap-2 px-3.5 pt-1 pb-3 sm:px-4 sm:pb-3.5">
		<KbdGroup class="hidden sm:inline-flex">
			<Kbd>{submitModifierKey}</Kbd>
			<Kbd>↵</Kbd>
		</KbdGroup>
		<Button
			bind:ref={submitButtonElement}
			type="button"
			size="icon"
			class="size-9 rounded-full shadow-sm"
			aria-label={submitLabel}
			title={submitLabel}
			onclick={quickTask.addFromNote}
			disabled={!canSubmit}
			aria-busy={quickTask.isAdding}
		>
			{#if quickTask.isAdding}
				<Spinner aria-hidden="true" />
			{:else}
				<ArrowUpIcon class="size-4 stroke-[2.25]" aria-hidden="true" />
			{/if}
		</Button>
	</div>
</div>

<p
	id="task-quick-add-description"
	class="px-2 text-center text-xs leading-relaxed text-white/75 drop-shadow-[0_1px_2px_rgba(0,0,0,0.6)] dark:text-muted-foreground/80"
>
	{text.quickAddHint}
</p>
