<script lang="ts">
	import AgentSessionView from '$lib/components/agent-session-view.svelte';
	import { pageComposer } from '$lib/components/page-composer.svelte';
	import { temporarySessions } from '$lib/messenger/temporary-sessions.svelte';
	import * as AlertDialog from '$lib/components/ui/alert-dialog';
	import * as Drawer from '$lib/components/ui/drawer';
	import { appShellText } from '$lib/i18n/app-shell-text';
	import { createPageText } from '$lib/i18n/page-text.svelte';

	let { open = $bindable(false), channelID, title }: { open?: boolean; channelID: string; title: string } = $props();

	const text = createPageText(appShellText);
	let sessionRootID = $state<string | null>(null);
	let isConfirmingEnd = $state(false);
	let sheetElement = $state<HTMLElement | null>(null);
	let overlayElement = $state<HTMLElement | null>(null);

	$effect(() => {
		if (open) return pageComposer.claim();
	});

	function confirmEnd(): void {
		isConfirmingEnd = true;
		returnToRest(sheetElement, { transform: 'translate3d(0, 0, 0)' });
		returnToRest(overlayElement, { opacity: '1' });
	}

	function returnToRest(element: HTMLElement | null, rest: { transform: string } | { opacity: string }): void {
		if (element) Object.assign(element.style, { transition: 'transform 250ms var(--ease-drawer), opacity 250ms var(--ease-drawer)' }, rest);
	}

	function endSession(): void {
		isConfirmingEnd = false;
		open = false;
		void temporarySessions.endEveryOpen();
	}
</script>

<Drawer.Root bind:open={() => open, (isOpen) => !isOpen && confirmEnd()} shouldScaleBackground={false}>
	<Drawer.Content
		bind:ref={sheetElement}
		bind:overlayRef={overlayElement}
		class="agent-session-sheet [--session-top-inset:2rem] data-[vaul-drawer-direction=bottom]:max-h-[90dvh]"
		overlayProps={{ class: 'bg-black/40 supports-backdrop-filter:backdrop-blur-none', onclick: confirmEnd }}
		interactOutsideBehavior="ignore"
	>
		<Drawer.Title class="sr-only">{title}</Drawer.Title>
		<div class="absolute inset-x-0 top-0 z-20 h-11" aria-hidden="true"></div>
		<div data-vaul-no-drag class="flex min-h-0 flex-1 flex-col">
			<AgentSessionView {channelID} bind:sessionRootID composerPlaceholder={text.askAgent} showsDates={false} />
		</div>
	</Drawer.Content>
</Drawer.Root>

<AlertDialog.Root bind:open={isConfirmingEnd}>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>{text.endAgentSessionTitle}</AlertDialog.Title>
			<AlertDialog.Description>{text.endAgentSessionDescription}</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel>{text.cancel}</AlertDialog.Cancel>
			<AlertDialog.Action variant="destructive" onclick={endSession}>{text.endAgentSession}</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>

<style>
	:global(.agent-session-sheet) {
		interpolate-size: allow-keywords;
		transition: height 250ms var(--ease-out-strong);
	}

	@media (prefers-reduced-motion: reduce) {
		:global(.agent-session-sheet) {
			transition: none;
		}
	}
</style>
