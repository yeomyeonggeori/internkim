<script lang="ts">
	import { onMount } from 'svelte';
	import type { Attachment } from 'svelte/attachments';
	import FileQuestionIcon from '@lucide/svelte/icons/file-question';
	import * as Empty from '$lib/components/ui/empty';
	import DocumentPreviewSkeleton from './document-preview-skeleton.svelte';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { codeLanguageForFile } from '$lib/files/view';
	import { createLazyComponent, LazyComponentView } from '$lib/lazy';
	import { isTooLargeToPreview, previewKindOf } from './kind';
	import { previewText } from './text';

	const pdfPreview = createLazyComponent(() => import('./pdf-preview.svelte'));
	const spreadsheetPreview = createLazyComponent(() => import('./spreadsheet-preview.svelte'));
	const presentationPreview = createLazyComponent(() => import('./presentation-preview.svelte'));
	const wordPreview = createLazyComponent(() => import('./word-preview.svelte'));
	const htmlPreview = createLazyComponent(() => import('./html-preview.svelte'));
	const markdownPreview = createLazyComponent(() => import('./markdown-preview.svelte'));
	const codePreview = createLazyComponent(() => import('./code-preview.svelte'));

	let {
		fileName,
		size,
		readURL,
		isMiniature = false,
		onAspectRatio
	}: {
		fileName: string;
		size?: number;
		readURL: () => Promise<string>;
		isMiniature?: boolean;
		onAspectRatio?: (aspectRatio: number) => void;
	} = $props();

	const text = createPageText(previewText);
	const kind = $derived(previewKindOf(fileName));
	const isTooLarge = $derived(size !== undefined && isTooLargeToPreview(fileName, size));
	const textualKinds = ['markdown', 'code', 'text'];
	let bytes = $state.raw<ArrayBuffer | null>(null);
	let failure = $state('');
	const imageURL = $derived(bytes && kind === 'image' ? URL.createObjectURL(new Blob([bytes], { type: imageTypeOf(fileName) })) : '');
	const plainText = $derived(bytes && textualKinds.includes(kind) ? new TextDecoder().decode(bytes) : '');

	onMount(() => {
		if (kind === 'none' || isTooLarge) return;
		if (kind === 'pdf') pdfPreview.preload();
		else if (kind === 'spreadsheet') spreadsheetPreview.preload();
		else if (kind === 'presentation') presentationPreview.preload();
		else if (kind === 'word') wordPreview.preload();
		else if (kind === 'html') htmlPreview.preload();
		else if (kind === 'markdown') markdownPreview.preload();
		else if (kind === 'code') codePreview.preload();
		readURL().then(fetchBytes).then(
			(fetched) => (bytes = fetched),
			showFailure
		);
	});

	$effect(() => {
		const url = imageURL;
		return () => {
			if (url) URL.revokeObjectURL(url);
		};
	});

	async function fetchBytes(url: string): Promise<ArrayBuffer> {
		const response = await fetch(url, { cache: 'no-store' });
		if (!response.ok) throw new Error(`the file answered ${response.status}`);
		return response.arrayBuffer();
	}

	function imageTypeOf(name: string): string {
		return name.toLowerCase().endsWith('.svg') ? 'image/svg+xml' : '';
	}

	const reportsAspectRatio: Attachment<HTMLElement> = (element) => {
		const observer = new ResizeObserver(() => {
			if (element.offsetHeight > 0) onAspectRatio?.(element.offsetWidth / element.offsetHeight);
		});
		observer.observe(element);
		return () => observer.disconnect();
	};

	function showFailure(error: unknown) {
		console.error('preview failed', error);
		failure = text.failed;
	}
</script>

{#snippet loadingPreview()}
	<DocumentPreviewSkeleton variant={kind === 'spreadsheet' ? 'sheet' : 'page'} {isMiniature} label={text.loading} />
{/snippet}

{#if kind === 'none' || isTooLarge}
	<Empty.Root class="h-full">
		<Empty.Header>
			<Empty.Media variant="icon"><FileQuestionIcon /></Empty.Media>
			<Empty.Title>{isTooLarge ? text.tooLarge : text.unsupported}</Empty.Title>
			<Empty.Description>{text.unsupportedHint}</Empty.Description>
		</Empty.Header>
	</Empty.Root>
{:else if failure}
	<p role="alert" class="text-destructive flex h-full items-center justify-center p-6 text-sm">{failure}</p>
{:else if !bytes}
	{@render loadingPreview()}
{:else if kind === 'pdf'}
	<LazyComponentView loader={pdfPreview} props={{ bytes, onFailure: showFailure }} fallback={loadingPreview} onError={showFailure} />
{:else if kind === 'spreadsheet'}
	<LazyComponentView loader={spreadsheetPreview} props={{ bytes, fileName, onFailure: showFailure }} fallback={loadingPreview} onError={showFailure} />
{:else if kind === 'presentation'}
	<LazyComponentView loader={presentationPreview} props={{ bytes, isMiniature, onAspectRatio, onFailure: showFailure }} fallback={loadingPreview} onError={showFailure} />
{:else if kind === 'word'}
	<LazyComponentView loader={wordPreview} props={{ bytes, isMiniature, onAspectRatio, onFailure: showFailure }} fallback={loadingPreview} onError={showFailure} />
{:else if kind === 'html'}
	<LazyComponentView loader={htmlPreview} props={{ bytes, isMiniature }} fallback={loadingPreview} onError={showFailure} />
{:else if kind === 'image'}
	<div class="flex h-full items-center justify-center overflow-auto p-4">
		<img src={imageURL} alt={fileName} class="max-h-full max-w-full object-contain shadow-sm" />
	</div>
{:else if kind === 'markdown'}
	<div class="h-full overflow-auto">
		<div class="p-6" {@attach reportsAspectRatio}>
			<LazyComponentView loader={markdownPreview} props={{ source: plainText }} fallback={loadingPreview} onError={showFailure} />
		</div>
	</div>
{:else if kind === 'code'}
	<div class="h-full overflow-auto">
		<div class="p-4" {@attach reportsAspectRatio}>
			<LazyComponentView loader={codePreview} props={{ code: plainText, lang: codeLanguageForFile(fileName) ?? 'bash' }} fallback={loadingPreview} onError={showFailure} />
		</div>
	</div>
{:else}
	<div class="h-full overflow-auto">
		<pre class="p-6 font-sans text-sm leading-relaxed break-words whitespace-pre-wrap" {@attach reportsAspectRatio}>{plainText}</pre>
	</div>
{/if}
