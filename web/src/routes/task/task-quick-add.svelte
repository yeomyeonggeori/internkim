<script lang="ts">
	import { onDestroy } from 'svelte';
	import BottomSheet from '$lib/components/bottom-sheet.svelte';
	import PageFloatingAction from '$lib/components/page-floating-action.svelte';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import { TaskQuickAddController } from './task-quick-add-controller.svelte';
	import type { TaskQuickCreateController } from './task-quick-create-controller.svelte';
	import TaskQuickAddPanel from './task-quick-add-panel.svelte';
	import { quickAddOverlayClass, quickAddPanelClass } from './task-quick-add-style';
	import { taskText } from './text';
	import { IsMobile } from '$lib/hooks/is-mobile.svelte';
	import type { PageText } from '$lib/i18n/page-text.svelte';

	type TaskPageText = PageText<typeof taskText>;

	type Props = {
		quickTask: TaskQuickCreateController;
		hasMembers: boolean;
		text: TaskPageText['task'];
	};

	let { quickTask, hasMembers, text }: Props = $props();

	const quickAddPanel = new TaskQuickAddController();
	const isMobile = new IsMobile();

	let launcherLabel = $derived(quickAddPanel.isOpen ? text.quickAddClose : text.quickAddTitle);
	let panelClass = $derived(quickAddPanelClass(quickAddPanel.isPanelVisible));
	let overlayClass = $derived(quickAddOverlayClass(quickAddPanel.isPanelVisible));

	function toggleQuickAddPanel(): void {
		quickAddPanel.toggle(hasMembers);
	}

	function closeQuickAddPanel(): void {
		quickAddPanel.close(true);
	}

	onDestroy(() => {
		quickAddPanel.destroy();
	});
</script>

<svelte:window onkeydown={(event) => !isMobile.current && quickAddPanel.handleKeydown(event)} />

{#snippet panel()}
	<TaskQuickAddPanel
		{quickTask}
		{hasMembers}
		{text}
		bind:textareaElement={quickAddPanel.textareaElement}
		bind:submitButtonElement={quickAddPanel.submitButtonElement}
	/>
{/snippet}

{#if isMobile.current}
	<BottomSheet
		id="task-quick-add-panel"
		open={quickAddPanel.isOpen}
		title={text.quickAddTitle}
		onDismiss={closeQuickAddPanel}
		onOpenAutoFocus={(event) => {
			event.preventDefault();
			quickAddPanel.textareaElement?.focus();
		}}
		class="pb-[max(0.75rem,var(--app-viewport-safe-bottom,var(--app-safe-bottom)))]"
	>
		{@render panel()}
	</BottomSheet>
{:else if quickAddPanel.isPanelMounted}
	<button
		type="button"
		class={overlayClass}
		aria-label={text.quickAddBackdropClose}
		onclick={closeQuickAddPanel}
	></button>
	<div
		id="task-quick-add-panel"
		role="dialog"
		aria-modal="true"
		aria-labelledby="task-quick-add-title"
		aria-describedby="task-quick-add-description"
		class={panelClass}
	>
		{@render panel()}
	</div>
{/if}

<PageFloatingAction
	bind:ref={quickAddPanel.launcherElement}
	label={launcherLabel}
	icon={PlusIcon}
	data-task-quick-add-launcher
	aria-controls="task-quick-add-panel"
	aria-expanded={quickAddPanel.isOpen}
	disabled={!hasMembers && !quickAddPanel.isOpen}
	onclick={toggleQuickAddPanel}
/>

<style>
	@media (min-width: 640px) {
		:global([data-task-quick-add-launcher][aria-expanded='true']) {
			pointer-events: none;
			opacity: 0;
			transform: scale(0.92);
		}
	}

	:global(body:has([data-slot='sheet-content'][data-state='open']) [data-task-quick-add-launcher][aria-expanded='false']),
	:global(body:has([data-slot='sheet-content'][data-open]) [data-task-quick-add-launcher][aria-expanded='false']) {
		pointer-events: none;
		opacity: 0;
		transform: translateY(0.5rem) scale(0.95);
	}
</style>
