<script lang="ts">
	import AgentSessionView from '$lib/components/agent-session-view.svelte';
	import { temporarySessions } from '$lib/messenger/temporary-sessions.svelte';
	import * as AlertDialog from '$lib/components/ui/alert-dialog';
	import BottomSheet from '$lib/components/bottom-sheet.svelte';
	import { appShellText } from '$lib/i18n/app-shell-text';
	import { createPageText } from '$lib/i18n/page-text.svelte';

	let { open = $bindable(false), channelID, title }: { open?: boolean; channelID: string; title: string } = $props();

	const text = createPageText(appShellText);
	let sessionRootID = $state<string | null>(null);
	let isConfirmingEnd = $state(false);

	function endSession(): void {
		isConfirmingEnd = false;
		open = false;
		void temporarySessions.endEveryOpen();
	}
</script>

<BottomSheet {open} {title} onDismiss={() => (isConfirmingEnd = true)} class="pb-[var(--app-viewport-safe-bottom,var(--app-safe-bottom))] [--session-top-inset:2rem]">
	<div class="absolute inset-x-0 top-0 z-20 h-11" aria-hidden="true"></div>
	<div data-vaul-no-drag class="flex min-h-0 flex-1 flex-col">
		<AgentSessionView {channelID} bind:sessionRootID composerPlaceholder={text.askAgent} showsDates={false} />
	</div>
</BottomSheet>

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
