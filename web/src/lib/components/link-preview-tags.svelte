<script lang="ts">
	import { page } from '$app/state';

	let { siteName }: { siteName: string } = $props();

	const image = { path: '/link-preview.png', width: 1200, height: 630 };
	const imageAddress = $derived(new URL(image.path, page.url.origin).href);
</script>

<svelte:head>
	<meta property="og:type" content="website" />
	<meta property="og:site_name" content={siteName} />
	<meta property="og:image" content={imageAddress} />
	<meta property="og:image:width" content={String(image.width)} />
	<meta property="og:image:height" content={String(image.height)} />
	<meta property="og:image:alt" content={siteName} />
	<meta name="twitter:card" content="summary_large_image" />
</svelte:head>
