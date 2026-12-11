<script lang="ts">
	import TooltipIconButton from '$lib/components/tooltip-icon-button.svelte';
	import * as Avatar from '$lib/components/ui/avatar';
	import * as DropdownMenu from '$lib/components/ui/dropdown-menu';
	import { Separator } from '$lib/components/ui/separator';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import ArchiveIcon from '@lucide/svelte/icons/archive';
	import ArchiveXIcon from '@lucide/svelte/icons/archive-x';
	import ArrowLeftIcon from '@lucide/svelte/icons/arrow-left';
	import ForwardIcon from '@lucide/svelte/icons/forward';
	import MailIcon from '@lucide/svelte/icons/mail';
	import MoreVerticalIcon from '@lucide/svelte/icons/more-vertical';
	import ReplyIcon from '@lucide/svelte/icons/reply';
	import Trash2Icon from '@lucide/svelte/icons/trash-2';
	import { MediaQuery } from 'svelte/reactivity';

	import { Button } from '$lib/components/ui/button';
	import { fitFrameToContent } from './mail-message-frame';
	import { MAIL_MESSAGE_IFRAME_SANDBOX, mailHTMLDocument, mailMessageFullDateLabel, mailSenderAddress, mailSenderName } from './mail-message-utils';
	import type { MailMoveTarget } from './mail-page-utils';
	import type { MailMessage } from './mail-types';
	import type { mailText } from './text';
	import type { PageText } from '$lib/i18n/page-text.svelte';

	const MAIL_MOVE_TARGET_ICONS = { archive: ArchiveIcon, junk: ArchiveXIcon, trash: Trash2Icon };
	const isMobile = new MediaQuery('(max-width: 639px)');

	type Props = {
		selectedMessage: MailMessage | null;
		hasVisibleMessages: boolean;
		isLoadingMessage: boolean;
		messageBody: string;
		messageBodyHTML: string;
		moveTargets: MailMoveTarget[];
		text: PageText<typeof mailText>;
		moveSelectedMessage: (target: MailMoveTarget) => void | Promise<void>;
		markSelectedMessageUnread: () => void | Promise<void>;
		openReply: () => void;
		openForward: () => void;
		goBack?: () => void;
	};

	let {
		selectedMessage,
		hasVisibleMessages,
		isLoadingMessage,
		messageBody,
		messageBodyHTML,
		moveTargets,
		text,
		moveSelectedMessage,
		markSelectedMessageUnread,
		openReply,
		openForward,
		goBack
	}: Props = $props();

	const senderName = $derived(mailSenderName(selectedMessage?.from ?? ''));
	const senderAddress = $derived(mailSenderAddress(selectedMessage?.from ?? ''));
	const senderInitials = $derived(
		senderName
			.split(/[\s@.]+/)
			.filter(Boolean)
			.slice(0, 2)
			.map((chunk) => chunk[0].toUpperCase())
			.join('') || '?'
	);
	const dateLabel = $derived(mailMessageFullDateLabel(selectedMessage?.date ?? '', new Date(), text.dateLocale));
</script>

<section class="flex min-h-0 flex-1 flex-col bg-background">
	<header class="flex h-[52px] shrink-0 items-center gap-1 border-b px-2 sm:px-3">
		{#if goBack}
			<TooltipIconButton label={text.backToList} variant="ghost" size="icon-sm" onclick={goBack}>
				<ArrowLeftIcon />
			</TooltipIconButton>
		{/if}
		{#if selectedMessage}
			<div class="flex items-center gap-1 max-sm:ml-auto">
				{#each moveTargets as target (target)}
					{@const Icon = MAIL_MOVE_TARGET_ICONS[target]}
					<TooltipIconButton label={text.moveTargets[target]} variant="ghost" size="icon-sm" onclick={() => moveSelectedMessage(target)}>
						<Icon />
					</TooltipIconButton>
				{/each}
				<Separator orientation="vertical" class="mx-1 hidden !h-5 sm:block" />
				<TooltipIconButton class="hidden sm:inline-flex" label={text.markUnread} variant="ghost" size="icon-sm" disabled={!selectedMessage.isRead} onclick={markSelectedMessageUnread}>
					<MailIcon />
				</TooltipIconButton>
			</div>
			<div class="ml-auto hidden items-center gap-1 sm:flex">
				<Button variant="outline" size="sm" onclick={openReply}><ReplyIcon />{text.reply}</Button>
				<Button variant="ghost" size="sm" onclick={openForward}><ForwardIcon />{text.forward}</Button>
			</div>
			<DropdownMenu.Root>
				<DropdownMenu.Trigger>
					{#snippet child({ props })}
						<TooltipIconButton label={text.moreActions} variant="ghost" size="icon-sm" {...props}>
							<MoreVerticalIcon />
						</TooltipIconButton>
					{/snippet}
				</DropdownMenu.Trigger>
				<DropdownMenu.Content align="end" class="w-48">
					{#if isMobile.current}
						<DropdownMenu.Group>
							<DropdownMenu.Item onSelect={openReply}><ReplyIcon />{text.reply}</DropdownMenu.Item>
							<DropdownMenu.Item onSelect={openForward}><ForwardIcon />{text.forward}</DropdownMenu.Item>
						</DropdownMenu.Group>
						<DropdownMenu.Separator />
					{/if}
					<DropdownMenu.Group>
						<DropdownMenu.Item disabled={!selectedMessage.isRead} onSelect={markSelectedMessageUnread}>
							<MailIcon />
							{text.markUnread}
						</DropdownMenu.Item>
					</DropdownMenu.Group>
				</DropdownMenu.Content>
			</DropdownMenu.Root>
		{/if}
	</header>

	{#if selectedMessage}
		<div class="min-h-0 flex-1 overflow-auto bg-muted/40">
			<article class="mx-auto flex w-full max-w-4xl flex-col gap-4 px-3 pt-5 pb-10 sm:px-7">
				<header class="flex items-start gap-3 px-1">
					<Avatar.Root class="mt-0.5 size-8">
						<Avatar.Fallback class="text-xs">{senderInitials}</Avatar.Fallback>
					</Avatar.Root>
					<div class="grid min-w-0 flex-1 gap-0.5">
						<h2 class="text-lg leading-snug font-semibold break-words">{selectedMessage.subject || text.noSubject}</h2>
						<p class="text-xs leading-5 text-muted-foreground">
							<span class="font-medium text-foreground">{senderName || text.unknownSender}</span>
							{#if senderAddress && senderAddress !== senderName}<span> · {senderAddress}</span>{/if}
							{#if selectedMessage.to}<span> · {text.to} {selectedMessage.to}</span>{/if}
							{#if dateLabel}<span class="tabular-nums"> · {dateLabel}</span>{/if}
						</p>
					</div>
				</header>
				{#if isLoadingMessage && !messageBodyHTML && !messageBody}
					<div role="status" aria-label={text.loadingMessage} aria-busy="true" class="rounded-xl bg-background px-6 py-6" data-testid="mail-body-loading-skeleton">
						<div aria-hidden="true" class="grid gap-3"><Skeleton class="h-4 w-4/5" /><Skeleton class="h-4 w-full" /><Skeleton class="h-4 w-11/12" /><Skeleton class="h-4 w-2/3" /><Skeleton class="mt-5 h-4 w-full" /><Skeleton class="h-4 w-3/4" /></div>
					</div>
				{:else if messageBodyHTML}
					<iframe
						title={text.messageBody}
						class="block h-[60vh] w-full rounded-xl bg-white"
						sandbox={MAIL_MESSAGE_IFRAME_SANDBOX}
						referrerpolicy="no-referrer"
						srcdoc={mailHTMLDocument(messageBodyHTML)}
						{@attach fitFrameToContent}
					></iframe>
				{:else}
					<p class="rounded-xl bg-background px-6 py-5 text-[15px] leading-7 break-words whitespace-pre-wrap">{messageBody}</p>
				{/if}
			</article>
		</div>
	{:else if hasVisibleMessages}
		<div class="p-8 text-center text-sm text-muted-foreground">{text.chooseMessage}</div>
	{/if}
</section>
