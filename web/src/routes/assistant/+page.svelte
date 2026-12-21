<script lang="ts">
	import SidebarPrimaryAction from '$lib/components/sidebar-primary-action.svelte';
	import SideSheet from '$lib/components/side-sheet.svelte';
	import FloatingCircleButton from '$lib/components/floating-circle-button.svelte';
	import UnreadBadge from '$lib/components/unread-badge.svelte';
	import { unreadBadgeLabel } from '$lib/messenger/unread-badge';
	import { messengerUnread } from '$lib/messenger/unread-total.svelte';
	import { createConversationReading } from '$lib/messenger/conversation-reading';
	import { givenNameOf } from '$lib/person-name';
	import { appNavigation } from '$lib/components/app-navigation.svelte';
	import { appShellText } from '$lib/i18n/app-shell-text';
	import { pageComposer } from '$lib/components/page-composer.svelte';
	import { onMount, untrack } from 'svelte';
	import { page } from '$app/state';
	import { replaceState } from '$app/navigation';
	import Channel from '$lib/components/channel/channel.svelte';
	import { IsMobile } from '$lib/hooks/is-mobile.svelte';
	import { ensureAgentConversation, fetchChannelConversation } from '$lib/components/channel/channel-api';
	import { relativeTime } from '$lib/components/channel/channel-time';
	import * as Sheet from '$lib/components/ui/sheet/index.js';
	import * as Sidebar from '$lib/components/ui/sidebar/index.js';
	import { channelText } from '$lib/i18n/channel-text';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import MenuIcon from '@lucide/svelte/icons/menu';
	import SquarePenIcon from '@lucide/svelte/icons/square-pen';
	import { sessionsOf, type AssistantSession } from './assistant-sessions';

	const text = createPageText(channelText);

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
		sessions = sessionsOf(await fetchChannelConversation(agentChannelID));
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
		const rootID = sessionRootID;
		if (!rootID || !hasLoadedSessions) return;
		if (!untrack(() => sessions).some((session) => session.rootID === rootID)) refreshSessions();
	});

	onMount(refreshSessions);

	const shellText = createPageText(appShellText);
	const { readThrough } = createConversationReading(messengerUnread.showReadThrough);
	const hasUnreadElsewhere = $derived(
		[...messengerUnread.agentSessions].some(([rootID, count]) => rootID !== sessionRootID && count > 0)
	);

	function sessionUnreadLabel(rootID: string): string {
		return unreadBadgeLabel({ status: 'exact', value: messengerUnread.agentSessions.get(rootID) ?? 0 });
	}
	const isMobile = new IsMobile();

	let channel = $state<Channel | null>(null);
	let isAgentWorkingInSession = $state(false);

	$effect.pre(() =>
		pageComposer.direct({
			placeholder: shellText.askAgent,
			send: async (message) => {
				await channel?.sendFromOutside(message);
			},
			get isStoppable() {
				return isAgentWorkingInSession;
			},
			stop: () => void channel?.stopSessionWork()
		})
	);
</script>

<svelte:head>
	<title>{text.title}</title>
</svelte:head>

<svelte:window onfocus={refreshSessions} />

{#snippet sessionList()}
	<Sidebar.Menu class="gap-0.5 p-2">
		{#each sessions as session (session.rootID)}
			<Sidebar.MenuItem>
				<Sidebar.MenuButton
					size="lg"
					isActive={session.rootID === sessionRootID}
					class="flex-col items-start justify-center gap-0.5"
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
	<SideSheet title={text.chatSessionsTitle} class="w-72">
		<div class="min-h-0 flex-1 overflow-y-auto">{@render sessionList()}</div>
	</SideSheet>
</Sheet.Root>

<div class="flex min-h-0 w-full flex-1">
	<aside class="hidden w-64 shrink-0 flex-col border-r sm:flex" aria-label={text.chatSessionsTitle}>
		<div class="p-2">
			<SidebarPrimaryAction label={text.newChat} onclick={() => chooseSession(null)} />
		</div>
		<div class="min-h-0 flex-1 overflow-y-auto">{@render sessionList()}</div>
	</aside>
	<div class="relative flex min-h-0 min-w-0 flex-1 flex-col">
		<FloatingCircleButton label={text.openChatSessions} onclick={() => (isSessionSheetOpen = true)} class="top-3 left-3">
			<MenuIcon />
			{#if hasUnreadElsewhere}
				<UnreadBadge dot class="absolute top-0.5 right-0.5" />
			{/if}
		</FloatingCircleButton>
		<FloatingCircleButton label={text.newChat} onclick={() => chooseSession(null)} class="top-3 right-3">
			<SquarePenIcon />
		</FloatingCircleButton>
		<Channel
			channelId={agentChannelID}
			isAwaitingChannel={agentChannelID === undefined}
			currentUserEmail={page.data.session?.authenticated ? page.data.session.email : ''}
			threadLayout="focus"
			bind:this={channel}
			greetingName={givenNameOf(appNavigation.userName)}
			isSessionView
			isComposerOutside={isMobile.current}
			bind:sessionRootID
			bind:isAgentWorkingInSession
			onReadThrough={(messageID, threadRootID, channelID) => readThrough(channelID, messageID, threadRootID)}
		/>
	</div>
</div>
