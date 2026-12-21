<script lang="ts">
	import { goto } from '$app/navigation';
	import AgentSessionView from '$lib/components/agent-session-view.svelte';
	import { appNavigation } from '$lib/components/app-navigation.svelte';
	import { pageComposer } from '$lib/components/page-composer.svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import Maximize2Icon from '@lucide/svelte/icons/maximize-2';
	import * as Drawer from '$lib/components/ui/drawer';
	import { appShellText } from '$lib/i18n/app-shell-text';
	import { createPageText } from '$lib/i18n/page-text.svelte';

	let { open = $bindable(false), channelID, title }: { open?: boolean; channelID: string; title: string } = $props();

	const text = createPageText(appShellText);
	let sessionRootID = $state<string | null>(null);

	$effect(() => {
		if (open) return pageComposer.claim();
	});

	function openInAssistant(rootID: string): void {
		open = false;
		void goto(appNavigation.link(`/assistant/?session=${encodeURIComponent(rootID)}`));
	}
</script>

<Drawer.Root bind:open shouldScaleBackground={false}>
	<Drawer.Content class="agent-session-sheet data-[vaul-drawer-direction=bottom]:max-h-[90dvh]">
		<div class="flex items-center gap-2 py-1 pr-2 pl-4">
			<Drawer.Title class="min-w-0 flex-1 truncate text-sm font-medium">{title}</Drawer.Title>
			<Button variant="ghost" size="icon-sm" aria-label={text.openAgentSession} disabled={!sessionRootID} onclick={() => sessionRootID && openInAssistant(sessionRootID)}>
				<Maximize2Icon />
			</Button>
		</div>
		<div data-vaul-no-drag class="flex min-h-0 flex-1 flex-col border-t">
			<AgentSessionView {channelID} bind:sessionRootID composerPlaceholder={text.askAgent} />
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
