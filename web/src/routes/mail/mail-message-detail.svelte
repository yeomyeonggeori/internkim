<script lang="ts">
	import TooltipIconButton from '$lib/components/tooltip-icon-button.svelte';
	import PersonAvatar from '$lib/components/person-avatar.svelte';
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
	import { mailPageMessageKey } from './mail-message-detail-cache';
	import { MAIL_MESSAGE_IFRAME_SANDBOX, mailHTMLDocument, mailMessageFullDateLabel, mailPersonName, mailRecipientSummary, mailSenderAddress } from './mail-message-utils';
	import { mailMemberNames } from './mail-member-names.svelte';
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

	const senderName = $derived(mailPersonName(selectedMessage?.from ?? '', mailMemberNames.byEmail));
	const senderAddress = $derived(mailSenderAddress(selectedMessage?.from ?? ''));
	const senderInitial = $derived(Array.from(senderName.trim())[0]?.toUpperCase() ?? '?');
	let isShowingDetails = $state(false);
	let failedLogoURL = $state('');
	$effect(() => {
		mailPageMessageKey(selectedMessage);
		isShowingDetails = false;
	});
	const recipientLines = $derived(
		[
			{ label: text.to, recipients: selectedMessage?.to ?? '' },
			{ label: text.fields.cc, recipients: selectedMessage?.cc ?? '' }
		].filter((line) => line.recipients.trim())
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
					{#if selectedMessage.senderLogoURL && failedLogoURL !== selectedMessage.senderLogoURL}
						<img
							src={selectedMessage.senderLogoURL}
							alt=""
							referrerpolicy="no-referrer"
							class="size-11 shrink-0 rounded-xl bg-white object-contain"
							onerror={() => (failedLogoURL = selectedMessage.senderLogoURL ?? '')}
						/>
					{:else}
						<PersonAvatar name={senderName} email={senderAddress} initial={senderInitial} class="size-11 shrink-0 rounded-xl text-lg" />
					{/if}
					<div class="grid min-w-0 flex-1 gap-0.5">
						<div class="flex min-w-0 items-baseline gap-2">
							<span class="truncate font-semibold">{senderName || text.unknownSender}</span>
							{#if isShowingDetails && senderAddress && senderAddress !== senderName}<span class="truncate text-xs text-muted-foreground">{senderAddress}</span>{/if}
							{#if dateLabel}<span class="ml-auto shrink-0 pl-3 text-xs text-muted-foreground tabular-nums">{dateLabel}</span>{/if}
						</div>
						<div class="flex min-w-0 items-baseline gap-3">
							<h2 class={isShowingDetails ? 'min-w-0 flex-1 text-[15px] break-words' : 'min-w-0 flex-1 truncate text-[15px]'}>{selectedMessage.subject || text.noSubject}</h2>
							<button type="button" class="shrink-0 text-xs text-brand hover:underline" aria-expanded={isShowingDetails} onclick={() => (isShowingDetails = !isShowingDetails)}>
								{isShowingDetails ? text.hideDetails : text.showDetails}
							</button>
						</div>
						{#each recipientLines as line (line.label)}
							<p class={isShowingDetails ? 'text-xs break-words' : 'truncate text-xs'}>
								<span class="font-medium text-foreground/70">{line.label}:</span>
								<span class="text-muted-foreground">{isShowingDetails ? line.recipients : mailRecipientSummary(line.recipients, text.moreRecipients, mailMemberNames.byEmail)}</span>
							</p>
						{/each}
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
