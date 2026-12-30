<script lang="ts">
	import type { LinkPreview } from '$lib/messenger/messenger-api';
	import LoadingImage from '$lib/components/loading-image.svelte';
	import ChannelLinkVideo from './channel-link-video.svelte';

	let { preview }: { preview: LinkPreview } = $props();

	let failedImageURL = $state('');
	let failedVideoURL = $state('');
	const playableVideo = $derived(preview.video && preview.video.url !== failedVideoURL ? preview.video : null);

	const cardClass =
		'flex w-full flex-col overflow-hidden rounded-lg border bg-card text-card-foreground no-underline';
</script>

{#snippet summary()}
	<div class="grid gap-0.5 px-3 py-2">
		<span class="truncate text-xs text-muted-foreground">{preview.siteName}</span>
		<span class="line-clamp-2 text-sm font-medium">{preview.title}</span>
		{#if preview.description}
			<span class="line-clamp-2 text-xs text-muted-foreground">{preview.description}</span>
		{/if}
	</div>
{/snippet}

{#if playableVideo}
	<div class={cardClass}>
		<ChannelLinkVideo
			video={playableVideo}
			posterURL={preview.imageURL}
			title={preview.title}
			onFailed={() => (failedVideoURL = playableVideo.url)}
		/>
		<a href={preview.url} target="_blank" rel="noreferrer" class="no-underline transition-colors hover:bg-accent">
			{@render summary()}
		</a>
	</div>
{:else}
	<a href={preview.url} target="_blank" rel="noreferrer" class="{cardClass} transition-colors hover:bg-accent">
		{#if preview.imageURL && preview.imageURL !== failedImageURL}
			<LoadingImage
				src={preview.imageURL}
				alt=""
				loading="lazy"
				fill
				class="aspect-[1.91/1] w-full rounded-none"
				imageClass="object-cover"
				onFailed={() => (failedImageURL = preview.imageURL)}
			/>
		{/if}
		{@render summary()}
	</a>
{/if}
