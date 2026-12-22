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
	<div role="alert" class="px-4 py-2 text-xs text-destructive sm:rounded-2xl sm:border sm:border-destructive/30 sm:bg-popover/95 sm:py-3 sm:shadow-xl sm:backdrop-blur-xl">
		<p class="font-medium">{quickTask.failure}</p>
	</div>
{/if}

{#if quickTask.outcomes}
	<div class="border-b px-4 py-1 sm:rounded-2xl sm:border sm:border-border/70 sm:bg-popover/95 sm:py-2.5 sm:shadow-xl sm:backdrop-blur-xl">
		<TaskQuickAddOutcomes outcomes={quickTask.outcomes} {text} />
	</div>
{/if}

<div class="mx-4 mt-3 flex flex-col overflow-hidden rounded-[26px] [corner-shape:round] border border-input text-popover-foreground transition-colors focus-within:border-ring dark:bg-input/30 sm:mx-0 sm:mt-0 sm:rounded-[22px] sm:border-border sm:bg-popover/95 sm:dark:bg-popover/95 sm:shadow-[0_20px_50px_-12px_rgba(0,0,0,0.45)] sm:backdrop-blur-xl sm:transition-colors sm:focus-within:border-foreground/30 sm:dark:border-foreground/15 sm:dark:shadow-[0_24px_60px_-12px_rgba(0,0,0,0.75)]">
	<div class="px-4 pt-3.5 pb-1 sm:px-5 sm:pt-4 sm:pb-2">
		<textarea
			bind:this={textareaElement}
			rows={2}
			class="field-sizing-content max-h-44 min-h-24 w-full resize-none border-0 bg-transparent text-base leading-relaxed text-foreground outline-none placeholder:text-muted-foreground sm:placeholder:text-muted-foreground/60 sm:min-h-[54px] sm:text-[15px]"
			placeholder={text.quickAddPlaceholder}
			bind:value={quickTask.note}
			onkeydown={submitOnModifierEnter}
		></textarea>
	</div>

	<div class="flex items-center justify-end gap-2 p-2 sm:px-4 sm:pt-1 sm:pb-3.5">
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
	class="px-8 pt-2 text-xs leading-relaxed text-muted-foreground sm:px-2 sm:pt-0 sm:text-center sm:text-white/75 sm:drop-shadow-[0_1px_2px_rgba(0,0,0,0.6)] sm:dark:text-muted-foreground/80"
>
	{text.quickAddHint}
</p>
