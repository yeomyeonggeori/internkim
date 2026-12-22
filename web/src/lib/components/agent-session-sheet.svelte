<script lang="ts">
	import AgentSessionView from '$lib/components/agent-session-view.svelte';
	import { pageComposer } from '$lib/components/page-composer.svelte';
	import { temporarySessions } from '$lib/messenger/temporary-sessions.svelte';
	import FloatingCircleButton from '$lib/components/floating-circle-button.svelte';
	import XIcon from '@lucide/svelte/icons/x';
	import * as Drawer from '$lib/components/ui/drawer';
	import { appShellText } from '$lib/i18n/app-shell-text';
	import { createPageText } from '$lib/i18n/page-text.svelte';

	let { open = $bindable(false), channelID, title }: { open?: boolean; channelID: string; title: string } = $props();

	const text = createPageText(appShellText);
	let sessionRootID = $state<string | null>(null);

	$effect(() => {
		if (open) return pageComposer.claim();
	});

	function endSession(): void {
		open = false;
		void temporarySessions.endEveryOpen();
	}
</script>

<Drawer.Root bind:open shouldScaleBackground={false} dismissible={false}>
	<Drawer.Content
		class="agent-session-sheet data-[vaul-drawer-direction=bottom]:max-h-[90dvh]"
		overlayProps={{ class: 'bg-black/40 supports-backdrop-filter:backdrop-blur-none' }}
		showHandle={false}
	>
		<Drawer.Title class="sr-only">{title}</Drawer.Title>
		<FloatingCircleButton label={text.closeAgentSession} onclick={endSession} class="top-3 right-3 sm:flex">
			<XIcon />
		</FloatingCircleButton>
		<div data-vaul-no-drag class="flex min-h-0 flex-1 flex-col overflow-hidden rounded-t-[inherit]">
			<AgentSessionView {channelID} bind:sessionRootID composerPlaceholder={text.askAgent} showsDates={false} />
		</div>
	</Drawer.Content>
</Drawer.Root>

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
