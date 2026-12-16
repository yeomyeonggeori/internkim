<script lang="ts">
	import SearchIcon from '@lucide/svelte/icons/search';
	import * as InputGroup from '$lib/components/ui/input-group';
	import AnimatedHeight from '$lib/components/animated-height.svelte';
	import FileBrowserList, { type FileBrowserEntry } from '$lib/components/file-browser-list.svelte';
	import CurrencySwitcher from '$lib/components/currency-switcher.svelte';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import CompanyOverview from './company-overview.svelte';
	import { isEmptyCompany, localized } from './company';
	import { dataRoomCompanyText } from './company-text';
	import DocumentViewer from './document-viewer.svelte';
	import FolderBreadcrumb from './folder-breadcrumb.svelte';
	import GuestRoomFrame from './guest-room-frame.svelte';
	import {
		listedDocuments,
		sharedCategoryName,
		sharedFileName,
		subfolderEntries,
		type SharedDocument,
		type SharedRoom
	} from './guest-room';
	import { dataRoomText } from './text';
	import { previewSourceOf, type ViewerDocument } from './viewer';
	import { watermarkedExtension } from './storage-path';
	import { startDownload } from '$lib/files/download';
	import type { LinkPreview } from '$lib/messenger/messenger-api';

	let {
		room,
		canDownload,
		expiresAt,
		signFile,
		onDownload,
		isDownloading = false,
		onRefresh,
		fillsViewport = true,
		isPublished = false,
		websitePreview = null,
		isWebsitePreviewPending = false
	}: {
		room: SharedRoom;
		canDownload?: boolean;
		expiresAt?: string;
		signFile: (documentID: string, derivedFileName?: string) => Promise<string>;
		onDownload: (documentID: string, fileName: string) => void;
		isDownloading?: boolean;
		fillsViewport?: boolean;
		isPublished?: boolean;
		websitePreview?: LinkPreview | null;
		isWebsitePreviewPending?: boolean;
		onRefresh: () => void;
	} = $props();

	const text = createPageText(dataRoomText);
	let selectedCode = $state('');
	let query = $state('');
	let openID = $state<string | null>(null);
	const hasCompany = $derived(!isEmptyCompany(room.company));
	const hasDocumentsToShow = $derived(!isPublished || room.documents.length > 0 || !hasCompany);
	const companyText = $derived(dataRoomCompanyText[currentLocale.value]);
	const roomTitle = $derived(localized(room.company.profile.name, currentLocale.value) || text.sharedRoom);
	const selectedCategory = $derived(room.categories.find((category) => category.code === selectedCode));
	const parentCategory = $derived(room.categories.find((category) => category.code === selectedCategory?.parent));
	const visibleDocuments = $derived(listedDocuments(room, selectedCode, query));
	const entries = $derived([
		...(query ? [] : subfolderEntries(room, selectedCode, currentLocale.value)),
		...visibleDocuments.map(documentEntryOf)
	]);
	const viewerDocuments = $derived(visibleDocuments.map(viewerDocumentOf));
	const breadcrumbs = $derived([
		{ code: '', name: companyText.documents },
		...[parentCategory, selectedCategory]
			.filter((category) => category !== undefined)
			.map((category) => ({ code: category.code, name: sharedCategoryName(category, currentLocale.value) }))
	]);
	const openedAt = new Date();
	const watermark = $derived(
		`${room.viewer ?? text.publicViewer} · ${openedAt.toLocaleString(currentLocale.value === 'ko' ? 'ko-KR' : 'en-US', {
			dateStyle: 'medium',
			timeStyle: 'short'
		})}`
	);
	const expiryLabel = $derived(
		expiresAt
			? new Date(expiresAt).toLocaleString(currentLocale.value === 'ko' ? 'ko-KR' : 'en-US', {
					month: 'short',
					day: 'numeric',
					hour: 'numeric',
					minute: '2-digit'
				})
			: ''
	);
	const accessLine = $derived(
		[
			canDownload === undefined ? '' : canDownload ? text.downloadAllowed : text.viewOnly,
			expiryLabel ? `${text.expires} ${expiryLabel}` : ''
		]
			.filter(Boolean)
			.join(' · ')
	);

	function download(document: ViewerDocument) {
		const fileName = document.fileName ?? document.title;
		const shared = room.documents.find((candidate) => candidate.id === document.id);
		if (shared?.extension === watermarkedExtension) onDownload(document.id, fileName);
		else startDownload(signFile(document.id), fileName, document.id);
	}

	function categoryLabel(code: string): string {
		const category = room.categories.find((candidate) => candidate.code === code);
		return category ? sharedCategoryName(category, currentLocale.value) : code;
	}

	function documentEntryOf(document: SharedDocument): FileBrowserEntry {
		return {
			id: document.id,
			name: document.title,
			fileName: sharedFileName(document) ?? undefined,
			cells: [document.extension?.toUpperCase() ?? '', document.document_date ?? '']
		};
	}

	function viewerDocumentOf(document: SharedDocument): ViewerDocument {
		const details: [string, string][] = [
			[text.category, categoryLabel(document.category_code)],
			[text.date, document.document_date ?? ''],
			[text.status, document.status ?? ''],
			[text.fileType, document.extension?.toUpperCase() ?? '']
		];
		return {
			id: document.id,
			title: document.title,
			fileName: sharedFileName(document),
			category: categoryLabel(document.category_code),
			date: document.document_date ?? '',
			summary: document.summary ?? '',
			details: details.filter(([, value]) => value)
		};
	}

	function openFolder(code: string) {
		selectedCode = code;
		openID = null;
	}

	function openEntry(entry: FileBrowserEntry) {
		if (entry.isDirectory) {
			openFolder(entry.id);
			return;
		}
		openID = entry.id;
	}
</script>
<GuestRoomFrame title={roomTitle} logo={room.company.logo ?? '/favicon.svg'} {accessLine} {fillsViewport} {onRefresh}>
	<div class="mx-auto grid w-full max-w-5xl flex-1 content-start gap-12 px-4 py-6">
		{#if hasDocumentsToShow}
		<div class="grid min-w-0 gap-4">
			<div class="flex flex-wrap items-center justify-between gap-3">
				{#if selectedCode}<FolderBreadcrumb crumbs={breadcrumbs} onOpen={openFolder} />{:else}<h2 class="text-xl font-semibold">{companyText.documents}</h2>{/if}
				<InputGroup.Root class="bg-background w-full sm:w-72">
					<InputGroup.Addon><SearchIcon /></InputGroup.Addon>
					<InputGroup.Input type="search" placeholder={text.search} aria-label={text.search} bind:value={query} />
				</InputGroup.Root>
			</div>
			<AnimatedHeight>
				<FileBrowserList
					{entries}
					title={companyText.documents}
					nameLabel={text.name}
					countBadgeVariant="secondary"
					columns={[
						{ label: text.fileType, width: 'narrow' },
						{ label: text.date, width: 'wide' }
					]}
					emptyLabel={query ? text.noResults : text.empty}
					selectedID={openID ?? undefined}
					onSelect={openEntry}
				/>
			</AnimatedHeight>
			<p class="text-muted-foreground text-xs">{isPublished ? text.publishedNotice : text.confidential}</p>
		</div>
		{/if}
		{#if hasCompany}
			<section class="grid gap-4" aria-labelledby="guest-room-company">
				<div class="flex items-center justify-between gap-3">
					<h2 id="guest-room-company" class="text-xl font-semibold">{companyText.company}</h2>
					<CurrencySwitcher label={companyText.currency.label} asRecorded={companyText.currency.asRecorded} />
				</div>
				<CompanyOverview company={room.company} sharedWith={room.viewer} {isPublished} {websitePreview} {isWebsitePreviewPending} />
			</section>
		{/if}
	</div>
</GuestRoomFrame>

<DocumentViewer
	documents={viewerDocuments}
	bind:openID
	readSource={(document) =>
		previewSourceOf(document.fileName ?? '', (derivedFileName) => signFile(document.id, derivedFileName), canDownload ?? true)}
	onDownload={canDownload === false ? undefined : download}
	{isDownloading}
	{watermark}
/>
