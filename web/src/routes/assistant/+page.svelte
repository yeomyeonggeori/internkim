<script lang="ts">
	import SidebarPrimaryAction from '$lib/components/sidebar-primary-action.svelte';
	import PageScroll from '$lib/components/page-scroll.svelte';
	import SideSheet from '$lib/components/side-sheet.svelte';
	import FloatingCircleButton from '$lib/components/floating-circle-button.svelte';
	import UnreadBadge from '$lib/components/unread-badge.svelte';
	import { unreadBadgeLabel } from '$lib/messenger/unread-badge';
	import { messengerUnread } from '$lib/messenger/unread-total.svelte';
	import { agentQuestion } from '$lib/messenger/agent-question.svelte';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { appShellText } from '$lib/i18n/app-shell-text';
	import { followFingerSwipe } from '$lib/components/follow-finger-swipe';
	import { handleBackSwipeInPage } from '$lib/components/page-back-swipe.svelte';
	import { IsMobile } from '$lib/hooks/is-mobile.svelte';
	import { pageComposer } from '$lib/components/page-composer.svelte';
	import { onDestroy, onMount, untrack } from 'svelte';
	import { page } from '$app/state';
	import { afterNavigate, replaceState } from '$app/navigation';
	import AgentSessionView from '$lib/components/agent-session-view.svelte';
	import { ensureAgentConversation, fetchThreadRoots } from '$lib/components/channel/channel-api';
	import { relativeTime } from '$lib/components/channel/channel-time';
	import * as Sheet from '$lib/components/ui/sheet/index.js';
	import * as Sidebar from '$lib/components/ui/sidebar/index.js';
	import { channelText } from '$lib/i18n/channel-text';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import MenuIcon from '@lucide/svelte/icons/menu';
	import SquarePenIcon from '@lucide/svelte/icons/square-pen';
	import { sessionsOf, type AssistantSession } from './assistant-sessions';
	import { SessionSheetSwipe } from './session-sheet-swipe.svelte';

	const text = createPageText(channelText);
	const isMobile = new IsMobile();
	const sessionSheetSwipe = new SessionSheetSwipe();
	const unknownSessionTitleWidths = ['w-4/5', 'w-3/5', 'w-2/3', 'w-1/2'];

	let agentChannelID = $state<string | undefined>(undefined);
	let sessions = $state<AssistantSession[]>([]);
	let hasLoadedSessions = $state(false);
	let hasSessionsFailed = $state(false);
	let isSessionSheetOpen = $state(false);
	let sessionRootID = $state<string | null>(sessionInAddress());


	function sessionInAddress(): string | null {
		return page.url.searchParams.get('session') || null;
	}

	function sessionInLocation(): string | null {
		return new URL(location.href).searchParams.get('session') || null;
	}

	async function loadSessions(): Promise<void> {
		agentChannelID ??= await ensureAgentConversation();
		sessions = sessionsOf(await fetchThreadRoots(agentChannelID));
		hasLoadedSessions = true;
	}

	function refreshSessions(): void {
		loadSessions().then(
			() => (hasSessionsFailed = false),
			() => (hasSessionsFailed = true)
		);
	}

	function keepSessionInAddress(rootID: string | null): void {
		if (sessionInLocation() === rootID) return;
		const address = new URL(location.href);
		if (rootID) address.searchParams.set('session', rootID);
		else address.searchParams.delete('session');
		replaceState(address, page.state);
	}

	let isLookingForUnread = $state(false);

	afterNavigate(() => {
		isLookingForUnread = sessionInLocation() === null && !agentQuestion.isPending;
	});

	$effect(() => {
		if (!isLookingForUnread) return;
		const latestUnread = messengerUnread.latestAgentSession;
		if (latestUnread === undefined && !messengerUnread.hasCounted) return;
		isLookingForUnread = false;
		if (latestUnread !== undefined) sessionRootID = latestUnread;
	});

	function stopLookingForUnread(): void {
		isLookingForUnread = false;
	}

	function chooseSession(rootID: string | null): void {
		sessionRootID = rootID;
		isSessionSheetOpen = false;
	}

	$effect(() => {
		const rootID = sessionRootID;
		untrack(() => keepSessionInAddress(rootID));
	});

	$effect(() => {
		const rootID = sessionInAddress();
		untrack(() => {
			if (rootID !== sessionRootID) sessionRootID = rootID;
		});
	});

	$effect(() => {
		const rootIDsToList = [...(sessionRootID ? [sessionRootID] : []), ...messengerUnread.agentSessions.keys()];
		if (!hasLoadedSessions) return;
		const listedRootIDs = new Set(untrack(() => sessions).map((session) => session.rootID));
		if (rootIDsToList.some((rootID) => !listedRootIDs.has(rootID))) refreshSessions();
	});

	onMount(refreshSessions);
	onDestroy(() => sessionSheetSwipe.destroy());

	$effect(() => {
		if (!isMobile.current) return;
		return handleBackSwipeInPage();
	});

	const shellText = createPageText(appShellText);
	const hasUnreadElsewhere = $derived(
		[...messengerUnread.agentSessions].some(([rootID, count]) => rootID !== sessionRootID && count > 0)
	);

	function sessionUnreadLabel(rootID: string): string {
		return unreadBadgeLabel({ status: 'exact', value: messengerUnread.agentSessions.get(rootID) ?? 0 });
	}

	let sessionView = $state<AgentSessionView | null>(null);
	let isSessionStoppable = $state(false);

	$effect.pre(() =>
		pageComposer.direct({
			placeholder: shellText.askAgent,
			send: async (message) => {
				await sessionView?.sendFromOutside(message);
			},
			get isStoppable() {
				return isSessionStoppable;
			},
			stop: () => sessionView?.stopSession()
		})
	);
</script>

<svelte:head>
	<title>{text.title}</title>
</svelte:head>

<svelte:window onfocus={refreshSessions} onpointerdown={stopLookingForUnread} onkeydown={stopLookingForUnread} />

{#snippet sessionList()}
	<Sidebar.Menu class="gap-0.5 p-2">
		{#if !hasLoadedSessions && !hasSessionsFailed}
			{#each unknownSessionTitleWidths as width (width)}
				<div class="flex flex-col gap-0.5 p-2" aria-hidden="true">
					<div class="flex h-5 items-center"><Skeleton class="h-3.5 {width}" /></div>
					<div class="flex h-4 items-center"><Skeleton class="h-3 w-14" /></div>
				</div>
			{/each}
		{/if}
		{#each sessions as session (session.rootID)}
			<Sidebar.MenuItem>
				<Sidebar.MenuButton
					size="lg"
					isActive={session.rootID === sessionRootID}
					class="h-auto flex-col items-start justify-center gap-0.5"
					onclick={() => chooseSession(session.rootID)}
				>
					<span class="flex w-full items-center gap-2">
						<span class="min-w-0 flex-1 truncate">{session.title}</span>
						<UnreadBadge label={sessionUnreadLabel(session.rootID)} srLabel={shellText.unreadAgentMessages} />
					</span>
					<span class="text-muted-foreground text-xs font-normal">{relativeTime(session.lastActivityAt)}</span>
				</Sidebar.MenuButton>
			</Sidebar.MenuItem>
		{/each}
	</Sidebar.Menu>
	{#if hasSessionsFailed && sessions.length === 0}
		<p class="text-muted-foreground px-4 py-2 text-sm">{text.loadConversationsFailed}</p>
	{/if}
{/snippet}

<Sheet.Root bind:open={isSessionSheetOpen}>
	<SideSheet
		bind:ref={sessionSheetSwipe.sheetElement}
		title={text.chatSessionsTitle}
		style={sessionSheetSwipe.sheetStyle}
		overlayProps={{ style: sessionSheetSwipe.overlayStyle }}
		class="w-72"
	>
		<PageScroll>{@render sessionList()}</PageScroll>
	</SideSheet>
</Sheet.Root>

<div class="flex min-h-0 w-full flex-1 max-sm:[--session-top-inset:calc(var(--app-safe-top)+4rem)]">
	<aside class="bg-sidebar text-sidebar-foreground hidden w-64 shrink-0 flex-col border-r sm:flex" aria-label={text.chatSessionsTitle}>
		<SidebarPrimaryAction label={text.newChat} onclick={() => chooseSession(null)} />
		<div class="min-h-0 flex-1 overflow-y-auto">{@render sessionList()}</div>
	</aside>
	<div
		class="relative flex min-h-0 min-w-0 flex-1 flex-col"
		use:followFingerSwipe={sessionSheetSwipe.swipeOptions({
			open: () => (isSessionSheetOpen = true),
			close: () => (isSessionSheetOpen = false),
			disabled: !isMobile.current || isSessionSheetOpen
		})}
	>
		<FloatingCircleButton label={text.openChatSessions} onclick={() => (isSessionSheetOpen = true)} class="top-[calc(var(--app-safe-top)+0.75rem)] left-3">
			<MenuIcon />
			{#if hasUnreadElsewhere}
				<UnreadBadge dot class="absolute top-0.5 right-0.5" />
			{/if}
		</FloatingCircleButton>
		{#if sessionRootID}
			<FloatingCircleButton label={text.newChat} onclick={() => chooseSession(null)} class="top-[calc(var(--app-safe-top)+0.75rem)] right-3">
				<SquarePenIcon />
			</FloatingCircleButton>
		{/if}
		<AgentSessionView
			bind:this={sessionView}
			channelID={agentChannelID}
			isComposerOutsideOnPhone
			bind:sessionRootID
			bind:isSessionStoppable
			composerPlaceholder={shellText.askAgent}
		/>
	</div>
</div>
