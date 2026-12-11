<script lang="ts" module>
	export type LightboxItem = {
		kind: 'image' | 'video' | 'document';
		source: string;
		filename: string;
		identity: string;
		width?: number;
		height?: number;
	};
	export type LightboxView = { items: LightboxItem[]; index: number };
</script>

<script lang="ts">
	import ChevronLeftIcon from '@lucide/svelte/icons/chevron-left';
	import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
	import DownloadIcon from '@lucide/svelte/icons/download';
	import XIcon from '@lucide/svelte/icons/x';
	import ZoomInIcon from '@lucide/svelte/icons/zoom-in';
	import ZoomOutIcon from '@lucide/svelte/icons/zoom-out';
	import { untrack } from 'svelte';
	import { fade } from 'svelte/transition';
	import LoadingImage from '$lib/components/loading-image.svelte';
	import DocumentPreview from '$lib/files/preview/document-preview.svelte';
	import { Slider } from '$lib/components/ui/slider/index.js';
	import { channelText } from '$lib/i18n/channel-text';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { attachmentSource } from '$lib/stores/attachment-source.svelte';
	import { downloadAttachment } from './attachment-download';
	import DownloadIndicator from '$lib/files/download-indicator.svelte';
	import FileName from '$lib/files/file-name.svelte';
	import ChannelVideoPlayer from './channel-video-player.svelte';
	import { dragsToDismiss, LightboxDragDismiss } from './lightbox-drag-dismiss.svelte';
	import { LightboxPan, pansWhenZoomed } from './lightbox-pan.svelte';
	import LightboxPictureMenu from './lightbox-picture-menu.svelte';
	import { pinchesToZoom } from './lightbox-pinch-zoom';
	import { LightboxTrackpadActivity, tracksTrackpadActivity } from './lightbox-trackpad-activity.svelte';
	import { forgetOpenedPicture, isPictureOpenInHistory, rememberOpenedPicture } from './picture-history';

	let { view = $bindable() }: { view: LightboxView | null } = $props();

	const text = createPageText(channelText);
	const smallestZoomPercent = 100;
	const largestZoomPercent = 300;
	const zoomStepPercent = 10;

	let touchStartX = 0;
	let touchStartY = 0;
	let touchMoved = false;
	let touchHadSeveralFingers = false;
	let zoomPercent = $state(smallestZoomPercent);
	const drag = new LightboxDragDismiss({
		onDismiss: () => (view = null),
		isDisabled: () => zoomPercent !== smallestZoomPercent
	});
	const pan = new LightboxPan({
		isEnabled: () => zoomPercent !== smallestZoomPercent,
		scale: () => zoomPercent / 100
	});
	const trackpad = new LightboxTrackpadActivity();
	const zoomStepNearest = $derived(Math.round(zoomPercent / zoomStepPercent) * zoomStepPercent);

	$effect(() => {
		if (view) return;
		zoomPercent = smallestZoomPercent;
		drag.reset();
		pan.reset();
	});

	let isRememberedInHistory = false;

	$effect(() => {
		const isOpen = view !== null;
		untrack(() => {
			if (isOpen === isRememberedInHistory) return;
			isRememberedInHistory = isOpen;
			if (isOpen) rememberOpenedPicture();
			else forgetOpenedPicture();
		});
	});

	$effect(() => {
		if (isPictureOpenInHistory() || untrack(() => view) === null) return;
		isRememberedInHistory = false;
		view = null;
	});

	function step(delta: number) {
		if (!view || view.items.length < 2) return;
		const count = view.items.length;
		zoomPercent = smallestZoomPercent;
		pan.reset();
		view = { items: view.items, index: (view.index + delta + count) % count };
	}

	function zoomTo(percent: number) {
		zoomPercent = Math.min(largestZoomPercent, Math.max(smallestZoomPercent, percent));
		if (zoomPercent === smallestZoomPercent) pan.reset();
	}

	function zoomBy(deltaPercent: number) {
		zoomTo(zoomPercent + deltaPercent);
	}

	function handleKeydown(event: KeyboardEvent) {
		if (!view || event.defaultPrevented) return;
		if (event.key === 'Escape') view = null;
		else if (event.target instanceof HTMLMediaElement) return;
		else if (event.key === 'ArrowRight') step(1);
		else if (event.key === 'ArrowLeft') step(-1);
	}

	function handleTouchStart(event: TouchEvent) {
		if (event.touches.length > 1) {
			touchHadSeveralFingers = true;
			return;
		}
		touchHadSeveralFingers = false;
		touchStartX = event.changedTouches[0]?.clientX ?? 0;
		touchStartY = event.changedTouches[0]?.clientY ?? 0;
		touchMoved = false;
	}

	function handleTouchEnd(event: TouchEvent) {
		if (touchHadSeveralFingers || zoomPercent !== smallestZoomPercent) return;
		const deltaX = (event.changedTouches[0]?.clientX ?? 0) - touchStartX;
		const deltaY = (event.changedTouches[0]?.clientY ?? 0) - touchStartY;
		if (Math.abs(deltaX) < 40 || Math.abs(deltaX) < Math.abs(deltaY)) return;
		touchMoved = true;
		step(deltaX < 0 ? 1 : -1);
	}

	function keepTouchOnPlayer(event: TouchEvent) {
		event.stopPropagation();
	}

	function closeFromBackdrop() {
		if (touchMoved) {
			touchMoved = false;
			return;
		}
		view = null;
	}
</script>

<svelte:window onkeydown={handleKeydown} />
{#if view}
	{@const currentItem = view.items[view.index]}
	{@const hasMultiple = view.items.length > 1}
	{@const shown = attachmentSource.openable(currentItem.identity) || currentItem.source}
	<div
		class="pointer-events-auto fixed inset-0 z-(--layer-alert) flex items-center justify-center pt-[calc(var(--app-safe-top)+3.75rem)] pb-[calc(var(--app-safe-bottom)+3.75rem)]"
		data-channel-lightbox
		role="dialog"
		aria-modal="true"
		tabindex="-1"
		transition:fade={{ duration: 150 }}
		ontouchstart={handleTouchStart}
		ontouchend={handleTouchEnd}
		use:dragsToDismiss={drag}
		use:pansWhenZoomed={pan}
		use:tracksTrackpadActivity={trackpad}
		use:pinchesToZoom={{ isEnabled: () => currentItem.kind === 'image', zoomPercent: () => zoomPercent, zoomTo }}
	>
		<button
			type="button"
			style:opacity={drag.backdropOpacity}
			class="absolute inset-0 cursor-zoom-out bg-black/80"
			aria-label={text.closeViewer}
			onclick={closeFromBackdrop}
		></button>
		{#key view.index}
			{#if currentItem.kind === 'video'}
				<div class="z-10" role="presentation" ontouchstart={keepTouchOnPlayer} ontouchend={keepTouchOnPlayer}>
					<ChannelVideoPlayer
						source={shown}
						identity={currentItem.identity}
						onFailed={() => attachmentSource.renew(currentItem.identity)}
						width={currentItem.width}
						height={currentItem.height}
						variant="viewer"
					/>
				</div>
			{:else if currentItem.kind === 'document'}
				<div
					class="bg-background text-foreground z-10 h-full w-[min(64rem,calc(100vw-1.5rem))] overflow-hidden rounded-lg"
					role="presentation"
					ontouchstart={keepTouchOnPlayer}
					ontouchend={keepTouchOnPlayer}
				>
					<DocumentPreview fileName={currentItem.filename} readURL={() => attachmentSource.readable(currentItem.identity, shown)} />
				</div>
			{:else}
				<LightboxPictureMenu source={shown} filename={currentItem.filename} identity={currentItem.identity}>
					<div
						class={[
							'z-10',
							!drag.isDragging && !pan.isPanning && !trackpad.isActive && 'transition-transform',
							zoomPercent !== smallestZoomPercent && (pan.isPanning ? 'cursor-grabbing' : 'cursor-grab')
						]}
						style:transform={`translate(${pan.offset.x}px, ${drag.offset + pan.offset.y}px) scale(${zoomPercent / 100})`}
						data-lightbox-picture
					>
						<LoadingImage
							src={shown}
							onFailed={() => attachmentSource.renew(currentItem.identity)}
							width={currentItem.width}
							height={currentItem.height}
							alt=""
							loading="eager"
							maxHeight="calc(100dvh - 7.5rem - var(--app-safe-top) - var(--app-safe-bottom))"
							class="max-w-[calc(100vw-3rem)] rounded-md"
						/>
					</div>
				</LightboxPictureMenu>
			{/if}
		{/key}
		<div class="absolute inset-x-0 top-0 z-20 flex items-center gap-3 p-3 pt-[calc(var(--app-safe-top)+0.75rem)] text-white">
			<FileName name={currentItem.filename} class="flex-1 text-sm text-white/90" />
			<button
				type="button"
				class="flex size-9 items-center justify-center rounded-full transition hover:bg-white/20"
				aria-label={text.downloadAttachment}
				onclick={() => downloadAttachment(shown, currentItem.filename, currentItem.identity)}
			>
				<DownloadIndicator identity={currentItem.identity}>
					{#snippet idle()}
						<DownloadIcon class="size-5" />
					{/snippet}
				</DownloadIndicator>
			</button>
			{#if currentItem.kind === 'image'}
				<div class="flex items-center gap-2 max-md:hidden">
					<button
						type="button"
						class="flex size-9 items-center justify-center rounded-full transition hover:bg-white/20"
						aria-label={text.zoomOut}
						onclick={() => zoomBy(-zoomStepPercent)}
					>
						<ZoomOutIcon class="size-5" />
					</button>
					<Slider
						type="single"
						value={zoomStepNearest}
						onValueChange={zoomTo}
						min={smallestZoomPercent}
						max={largestZoomPercent}
						step={zoomStepPercent}
						class="w-28"
					/>
					<button
						type="button"
						class="flex size-9 items-center justify-center rounded-full transition hover:bg-white/20"
						aria-label={text.zoomIn}
						onclick={() => zoomBy(zoomStepPercent)}
					>
						<ZoomInIcon class="size-5" />
					</button>
					<span class="w-12 text-sm tabular-nums text-white/90">{Math.round(zoomPercent)}%</span>
				</div>
			{/if}
			<button
				type="button"
				class="flex size-9 items-center justify-center rounded-full transition hover:bg-white/20"
				aria-label={text.closeViewer}
				onclick={() => (view = null)}
			>
				<XIcon class="size-5" />
			</button>
		</div>
		{#if hasMultiple}
			<button
				type="button"
				class="absolute left-3 z-20 flex size-11 items-center justify-center rounded-full bg-white/10 text-white backdrop-blur transition hover:bg-white/20 max-md:hidden"
				aria-label="이전 이미지"
				onclick={() => step(-1)}
			>
				<ChevronLeftIcon class="size-6" />
			</button>
			<button
				type="button"
				class="absolute right-3 z-20 flex size-11 items-center justify-center rounded-full bg-white/10 text-white backdrop-blur transition hover:bg-white/20 max-md:hidden"
				aria-label="다음 이미지"
				onclick={() => step(1)}
			>
				<ChevronRightIcon class="size-6" />
			</button>
			<div
				class="absolute bottom-[calc(var(--app-safe-bottom)+1.25rem)] z-20 rounded-full bg-black/50 px-3 py-1 text-sm text-white/90"
			>
				{view.index + 1} / {view.items.length}
			</div>
		{/if}
	</div>
{/if}
