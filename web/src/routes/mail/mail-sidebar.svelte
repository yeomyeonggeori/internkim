<script lang="ts">
	import * as Sidebar from '$lib/components/ui/sidebar';
	import { Button } from '$lib/components/ui/button';
	import PencilIcon from '@lucide/svelte/icons/pencil';
	import SettingsIcon from '@lucide/svelte/icons/settings';
	import ArchiveIcon from '@lucide/svelte/icons/archive';
	import BookmarkIcon from '@lucide/svelte/icons/bookmark';
	import FileTextIcon from '@lucide/svelte/icons/file-text';
	import FolderIcon from '@lucide/svelte/icons/folder';
	import InboxIcon from '@lucide/svelte/icons/inbox';
	import MailIcon from '@lucide/svelte/icons/mail';
	import SendIcon from '@lucide/svelte/icons/send';
	import ShieldAlertIcon from '@lucide/svelte/icons/shield-alert';
	import StarIcon from '@lucide/svelte/icons/star';
	import Trash2Icon from '@lucide/svelte/icons/trash-2';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import SidebarUnreadMark from '$lib/components/sidebar-unread-mark.svelte';
	import { useSidebar } from '$lib/components/ui/sidebar';
	import { unreadBadgeLabel } from '$lib/messenger/unread-badge';
	import { createIntentPrefetch } from '$lib/ux';
	import { mailboxDisplayLabel, mailboxRoleOf, mailboxUnreadCount, mailboxUnreadCountText, type MailMailboxRole } from './mail-page-utils';
	import type { MailAccount, Mailbox } from './mail-types';
	import type { mailText } from './text';
	import type { PageText } from '$lib/i18n/page-text.svelte';

	type Props = {
		account: MailAccount;
		mailboxes: Mailbox[];
		selectedMailbox: string;
		hasLoadedAccount: boolean;
		isAccountConfigured: boolean | undefined;
		isMailboxListPending: boolean;
		text: PageText<typeof mailText>;
		openSettings: () => void;
		openCompose: () => void;
		selectMailbox: (mailboxName: string) => void;
		prefetchMailbox?: (mailboxName: string) => void;
	};

	let {
		account,
		mailboxes,
		selectedMailbox,
		hasLoadedAccount,
		isAccountConfigured,
		isMailboxListPending,
		text,
		openSettings,
		openCompose,
		selectMailbox,
		prefetchMailbox
	}: Props = $props();

	const sidebar = useSidebar();

	const mailboxPrefetcher = createIntentPrefetch<string>((mailboxName) => {
		if (!hasLoadedAccount || !account.isConfigured || mailboxName === selectedMailbox) return;
		prefetchMailbox?.(mailboxName);
	});

	const accountLabel = $derived.by(() => {
		if (isAccountConfigured === false) return text.accountDisconnected;
		if (!account.isConfigured) return '';
		return account.displayName || account.email || text.transportLabel;
	});

	const MAILBOX_ROLE_ICONS: Record<MailMailboxRole, typeof InboxIcon> = {
		inbox: InboxIcon,
		sent: SendIcon,
		drafts: FileTextIcon,
		starred: StarIcon,
		important: BookmarkIcon,
		archive: ArchiveIcon,
		all: MailIcon,
		spam: ShieldAlertIcon,
		trash: Trash2Icon,
		other: FolderIcon
	};

	const roleMailboxes = $derived(mailboxes.filter((mailbox) => mailboxRoleOf(mailbox) !== 'other'));
	const folderMailboxes = $derived(mailboxes.filter((mailbox) => mailboxRoleOf(mailbox) === 'other'));
	const canUseMail = $derived(hasLoadedAccount && account.isConfigured);

	function openMailbox(mailbox: Mailbox) {
		if (canUseMail) selectMailbox(mailbox.name);
	}

	function mailboxIcon(mailbox: Mailbox) {
		return MAILBOX_ROLE_ICONS[mailboxRoleOf(mailbox)];
	}
</script>

{#snippet mailboxItem(mailbox: Mailbox)}
	{@const Icon = mailboxIcon(mailbox)}
	{@const label = mailboxDisplayLabel(mailbox, text)}
	{@const unreadLabel = unreadBadgeLabel({ status: 'exact', value: mailboxUnreadCount(mailbox) })}
	<Sidebar.MenuItem>
		<Sidebar.MenuButton
			isActive={mailbox.name === selectedMailbox}
			tooltipContent={label}
			aria-disabled={!canUseMail}
			class={isAccountConfigured === false ? undefined : 'aria-disabled:opacity-100'}
			onpointerenter={() => mailboxPrefetcher.schedule(mailbox.name)}
			onpointerleave={() => mailboxPrefetcher.cancel()}
			onfocusin={() => mailboxPrefetcher.immediate(mailbox.name)}
			ontouchstart={() => mailboxPrefetcher.immediate(mailbox.name)}
			onclick={() => openMailbox(mailbox)}
		>
			<Icon />
			<span>{label}</span>
		</Sidebar.MenuButton>
		{#if isMailboxListPending && mailboxRoleOf(mailbox) === 'inbox'}
			<span aria-hidden="true" class="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 group-data-[collapsible=icon]:hidden">
				<Skeleton class="bg-foreground/8 h-[18px] w-5 rounded-[6px]" />
			</span>
		{:else}
			<SidebarUnreadMark label={unreadLabel} srLabel={mailboxUnreadCountText(mailbox, text)} isCollapsed={sidebar.state === 'collapsed'} />
		{/if}
	</Sidebar.MenuItem>
{/snippet}

<Sidebar.Root collapsible="icon" class="absolute h-full">
	<Sidebar.Header class="p-2 pt-3">
		<Button class="w-full justify-start overflow-hidden px-2" disabled={!canUseMail} aria-label={text.compose} onclick={openCompose}>
			<PencilIcon />
			<span
				class="transition-opacity delay-75 duration-200 ease-(--ease-out-strong) group-data-[collapsible=icon]:opacity-0 group-data-[collapsible=icon]:delay-0 group-data-[collapsible=icon]:duration-100"
			>
				{text.compose}
			</span>
		</Button>
	</Sidebar.Header>

	<Sidebar.Content>
		<Sidebar.Group>
			<Sidebar.GroupContent>
				<Sidebar.Menu aria-label={text.mailboxes}>
					{#each roleMailboxes as mailbox (mailbox.name)}
						{@render mailboxItem(mailbox)}
					{/each}
				</Sidebar.Menu>
			</Sidebar.GroupContent>
		</Sidebar.Group>
		{#if folderMailboxes.length}
			<Sidebar.Group>
				<Sidebar.GroupLabel>{text.folders}</Sidebar.GroupLabel>
				<Sidebar.GroupContent>
					<Sidebar.Menu>
						{#each folderMailboxes as mailbox (mailbox.name)}
							{@render mailboxItem(mailbox)}
						{/each}
					</Sidebar.Menu>
				</Sidebar.GroupContent>
			</Sidebar.Group>
		{/if}
	</Sidebar.Content>

	<Sidebar.Footer>
		<Sidebar.Menu>
			<Sidebar.MenuItem>
				<Sidebar.MenuButton size="sm" tooltipContent={text.settings} onclick={() => openSettings()}>
					<SettingsIcon />
					{#if accountLabel}
						<span>{accountLabel}</span>
					{:else}
						<span class="sr-only">{text.checkingMail}</span>
						<Skeleton aria-hidden="true" class="bg-foreground/8 h-3 w-28" />
					{/if}
				</Sidebar.MenuButton>
			</Sidebar.MenuItem>
		</Sidebar.Menu>
	</Sidebar.Footer>
</Sidebar.Root>
