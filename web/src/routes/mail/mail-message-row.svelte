<script lang="ts">
	import { Skeleton } from '$lib/components/ui/skeleton';
	import UnreadDot from '$lib/components/unread-dot.svelte';
	import PaperclipIcon from '@lucide/svelte/icons/paperclip';
	import { intentPrefetch } from '$lib/ux';
	import { cn } from '$lib/utils';
	import { mailMemberNames } from './mail-member-names.svelte';
	import { mailMessageTimeLabel, mailPersonName } from './mail-message-utils';
	import type { MailMessage } from './mail-types';
	import type { mailText } from './text';
	import type { PageText } from '$lib/i18n/page-text.svelte';

	type Props = {
		message?: MailMessage;
		isPlaceholder?: boolean;
		isActive?: boolean;
		isInteractive?: boolean;
		text: PageText<typeof mailText>;
		selectMessage?: (message: MailMessage) => void;
		prefetchMessage?: (message: MailMessage) => void;
	};

	let { message, isPlaceholder = false, isActive = false, isInteractive = true, text, selectMessage, prefetchMessage }: Props = $props();

	const rowClass = 'flex w-full flex-col items-start gap-0.5 border-b border-border/60 px-3 py-2.5 text-left sm:px-4 text-sm transition-colors data-[active=true]:bg-muted';
	const timeLabel = $derived(message ? mailMessageTimeLabel(message.date, text.yesterday, new Date(), text.dateLocale) : '');
	const isUnread = $derived(Boolean(message && !message.isRead));
</script>

{#snippet placeholderContent()}
	<div class="flex h-5 w-full items-center gap-2">
		<Skeleton class="h-3.5 w-28" />
		<Skeleton class="ml-auto h-3 w-10" />
	</div>
	<div class="flex h-5 w-full items-center"><Skeleton class="h-3 w-3/5" /></div>
	<div class="grid h-8 w-full grid-rows-2 items-center"><Skeleton class="h-2.5 w-full" /><Skeleton class="h-2.5 w-2/3" /></div>
{/snippet}

{#snippet rowContent()}
	{#if !message}
		{@render placeholderContent()}
	{:else}
		<span class="flex w-full items-center gap-2">
			<span class="flex min-w-0 flex-1 items-center gap-1.5">
				<span class="truncate text-[15px] leading-5 font-semibold">{mailPersonName(message.from, mailMemberNames.byEmail) || text.unknownSender}</span>
				{#if isUnread}
					<UnreadDot label={text.unread} />
				{/if}
			</span>
			{#if timeLabel}
				<span class={cn('shrink-0 text-xs tabular-nums', isUnread ? 'text-foreground/80' : 'text-muted-foreground')}>{timeLabel}</span>
			{/if}
		</span>
		<span class="flex w-full items-center gap-1.5">
			<span class="min-w-0 flex-1 truncate text-[13px] leading-5">{message.subject || text.noSubject}</span>
			{#if message.hasAttachments}
				<PaperclipIcon class="size-3.5 shrink-0 text-muted-foreground" role="img" aria-label={text.hasAttachments} />
			{/if}
		</span>
		<span class="line-clamp-2 min-h-8 w-full text-xs leading-4 break-words text-muted-foreground">{message.preview}</span>
	{/if}
{/snippet}

{#if isPlaceholder || !message}
	<div class="{rowClass} pointer-events-none" aria-hidden="true">
		{@render rowContent()}
	</div>
{:else if isInteractive}
	<button
		type="button"
		class="{rowClass} hover:bg-accent"
		data-active={isActive}
		onclick={() => selectMessage?.(message)}
		{@attach intentPrefetch(() => prefetchMessage?.(message))}
	>
		{@render rowContent()}
	</button>
{:else}
	<div class={rowClass} data-active={isActive}>
		{@render rowContent()}
	</div>
{/if}
