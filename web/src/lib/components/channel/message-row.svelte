<script lang="ts">
	import { Badge } from '$lib/components/ui/badge';
	import * as Message from '$lib/components/ui/message/index.js';
	import { channelText } from '$lib/i18n/channel-text';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import EmojiPicker from './emoji-picker.svelte';
	import MessageContextMenu from './message-context-menu.svelte';
	import MessageHoverBar from './message-hover-bar.svelte';
	import { openThreadOnTap } from './open-thread-on-tap';
	import { swallowClickAfterTouchHold } from './swallow-click-after-touch-hold';
	import { openContextMenuOnTouchHold } from './touch-hold';
	import { openContextMenu } from './open-context-menu.svelte';
	import { closeOnOutsidePress } from './outside-press-swallow';
	import { swipeToReply } from './swipe-to-reply';
	import type { ChannelMessage } from './channel-api';
	import type { MessageCopy } from './message-copy';
	import type { MessagePicture } from './channel-attachments';
	import type { MessagePresentation } from './message-presentation';
	import { downloadAttachment } from './attachment-download';
	import ReplyIcon from '@lucide/svelte/icons/reply';
	import { tick, type Snippet } from 'svelte';

	let {
		message,
		mine,
		startsGroup,
		senderName,
		canChange,
		canReply,
		canDelete,
		canEdit,
		canReport,
		isSettled,
		hasFooter,
		copyable,
		pictures,
		presentation = 'bubble',
		onReply,
		onEdit,
		onCopy,
		onDelete,
		onReact,
		onCapture,
		onReport,
		avatar,
		children,
		footer
	}: {
		message: ChannelMessage;
		mine: boolean;
		startsGroup: boolean;
		senderName: string;
		canChange: boolean;
		canReply: boolean;
		canDelete: boolean;
		canEdit: boolean;
		canReport: boolean;
		isSettled: boolean;
		hasFooter: boolean;
		copyable: MessageCopy;
		pictures: MessagePicture[];
		presentation?: MessagePresentation;
		onReply: () => void;
		onEdit: () => void;
		onCopy: (wanted: MessageCopy) => void;
		onDelete: () => void;
		onReact: (glyph: string) => void;
		onCapture?: () => void;
		onReport: () => void;
		avatar: Snippet;
		children: Snippet<[{ nameWidthPixels: number }]>;
		footer: Snippet<[{ openPicker: (anchor: HTMLElement) => void }]>;
	} = $props();

	const text = createPageText(channelText);
	let contentElement = $state<HTMLDivElement | null>(null);
	let measuredNameWidthPixels = $state(0);
	let isAnchoredPickerOpen = $state(false);
	let pickerAnchor = $state<HTMLElement | null>(null);
	const menuID = $props.id();
	const isContextMenuOpen = $derived(openContextMenu.isOpen(menuID));
	const setContextMenuOpen = (isOpen: boolean): void => openContextMenu.setOpen(menuID, isOpen);
	let isMenuFromBar = $state(false);
	let pictureUnderPointer = $state('');
	let isHoverBarMounted = $state(false);
	let unmountHoverBarTimer: ReturnType<typeof setTimeout> | undefined;

	function showHoverBar(): void {
		clearTimeout(unmountHoverBarTimer);
		isHoverBarMounted = true;
	}

	function scheduleHideHoverBar(): void {
		clearTimeout(unmountHoverBarTimer);
		unmountHoverBarTimer = setTimeout(() => {
			isHoverBarMounted = false;
		}, 260);
	}

	function handlePointerEnter(event: PointerEvent): void {
		if (event.pointerType === 'touch') return;
		showHoverBar();
	}

	function handleFocusOut(event: FocusEvent): void {
		const row = event.currentTarget;
		const next = event.relatedTarget;
		if (row instanceof HTMLElement && next instanceof Node && row.contains(next)) return;
		scheduleHideHoverBar();
	}

	$effect(() => () => clearTimeout(unmountHoverBarTimer));

	const canChangeThis = $derived(canChange && isSettled);
	const hasActions = $derived(canChangeThis || canReply || canReport || copyable.kind !== 'nothing' || onCapture !== undefined);
	const pictureUnderMenu = $derived(
		pictureUnderPointer
			? pictures.find((picture) => picture.identity === pictureUnderPointer)
			: copyable.kind === 'picture'
				? copyable.picture
				: undefined
	);
	const isDocument = $derived(presentation === 'document');
	const hasHeader = $derived(startsGroup && !mine && !isDocument && senderName !== '');

	function notePictureUnderPointer(event: PointerEvent): void {
		const touched = event.target;
		pictureUnderPointer = touched instanceof HTMLImageElement ? (touched.dataset.messagePicture ?? '') : '';
	}

	async function openPickerOnceTheMenuHasClosed(): Promise<void> {
		await tick();
		openPickerAt(contentElement);
	}

	const menuWidthPixels = 208;

	$effect(() => {
		if (!isContextMenuOpen) isMenuFromBar = false;
	});

	function isWithinMenu(target: Node): boolean {
		return target instanceof Element && target.closest('[data-slot="context-menu-content"], [data-slot="context-menu-sub-content"]') !== null;
	}

	$effect(() => {
		if (!isContextMenuOpen) return;
		return closeOnOutsidePress(isWithinMenu, () => setContextMenuOpen(false));
	});

	function openMenuAt(anchor: HTMLElement): void {
		const box = anchor.getBoundingClientRect();
		isMenuFromBar = true;
		contentElement?.dispatchEvent(
			new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: box.right - menuWidthPixels, clientY: box.bottom + 6 })
		);
	}

	function openPickerAt(anchor: HTMLElement | null): void {
		pickerAnchor = anchor;
		isAnchoredPickerOpen = true;
	}
</script>

<div
	role="group"
	data-message-id={message.id}
	data-held={isAnchoredPickerOpen}
	class="group/row relative -mx-4 px-4 py-1 transition-colors data-[held=true]:z-10 data-[held=true]:bg-muted/40 has-[[role=listbox]]:z-10 [@media(hover:hover)]:hover:z-10 [@media(hover:hover)]:hover:bg-muted/40"
	onpointerdown={notePictureUnderPointer}
	onpointerenter={handlePointerEnter}
	onpointerleave={scheduleHideHoverBar}
	onfocusin={showHoverBar}
	onfocusout={handleFocusOut}
	use:swipeToReply={{ onReply, disabled: !canReply || !isSettled }}
>
	<MessageContextMenu
		canChange={canChangeThis}
		{canReply}
		{canDelete}
		{canEdit}
		canCopyText={copyable.kind === 'text'}
		canCopyPicture={pictureUnderMenu !== undefined}
		canDownloadPicture={pictureUnderMenu !== undefined}
		{canReport}
		disabled={!isSettled || !hasActions}
		bind:open={() => isContextMenuOpen, setContextMenuOpen}
		omitsWhatTheBarOffers={isMenuFromBar}
		onQuickReact={onReact}
		onOpenPicker={openPickerOnceTheMenuHasClosed}
		{onReply}
		{onEdit}
		onCopyText={() => onCopy(copyable)}
		onCopyPicture={() => pictureUnderMenu && onCopy({ kind: 'picture', picture: pictureUnderMenu })}
		onDownloadPicture={() => pictureUnderMenu && downloadAttachment(pictureUnderMenu.address, pictureUnderMenu.filename, pictureUnderMenu.identity)}
		{onDelete}
		{onCapture}
		{onReport}
	>
		<div
			bind:this={contentElement}
			class="translate-x-(--swipe-offset,0px) group-[:not([data-swipe-armed])]/row:transition-transform"
			use:swallowClickAfterTouchHold={{ isMenuOpen: isContextMenuOpen }}
			use:openContextMenuOnTouchHold
			use:openThreadOnTap={{ onOpen: onReply, disabled: !canReply || !isSettled }}
		>
			<Message.Root align={mine ? 'end' : 'start'}>
				{#if !mine && !isDocument}
					{#if startsGroup}
						{@render avatar()}
					{:else}
						<Message.Avatar />
					{/if}
				{/if}
				<Message.Content>
					{#if hasHeader}
						<Message.Header class="-mb-2 px-0">
							<span class="flex items-center gap-1.5" bind:clientWidth={measuredNameWidthPixels}>
								{senderName}
								{#if message.sender.isWebhook}<Badge variant="secondary">{text.sentFromOutside}</Badge>{/if}
							</span>
						</Message.Header>
					{/if}
					{@render children({ nameWidthPixels: hasHeader ? measuredNameWidthPixels : 0 })}
					{#if hasFooter}
						<Message.Footer class="px-0">
							<div class="flex min-w-0 flex-wrap items-center gap-1.5 group-data-[align=end]/message:justify-end">
								{@render footer({ openPicker: openPickerAt })}
							</div>
						</Message.Footer>
					{/if}
				</Message.Content>
			</Message.Root>
		</div>
	</MessageContextMenu>
	{#if canReply}
		<div
			aria-hidden="true"
			class="text-muted-foreground group-data-[swipe-armed=true]/row:bg-foreground group-data-[swipe-armed=true]/row:text-background pointer-events-none absolute top-1/2 right-4 flex size-9 -translate-y-1/2 items-center justify-center rounded-full opacity-(--swipe-progress,0) transition-colors"
		>
			<ReplyIcon class="size-4" />
		</div>
	{/if}
	{#if hasActions && isSettled && (isHoverBarMounted || isAnchoredPickerOpen)}
		<MessageHoverBar
			{mine}
			canReact={canChangeThis}
			canReply={canReply && isSettled}
			{onReact}
			onOpenPicker={openPickerAt}
			{onReply}
			onOpenMenu={openMenuAt}
		/>
	{/if}
	{#if canChangeThis && isAnchoredPickerOpen}
		<EmojiPicker
			bind:open={isAnchoredPickerOpen}
			onPick={onReact}
			customAnchor={pickerAnchor ?? contentElement}
			side="top"
			align={mine ? 'end' : 'start'}
		/>
	{/if}
</div>
