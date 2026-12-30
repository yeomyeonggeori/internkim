<script lang="ts">
	import { userFacingFailure } from '$lib/user-facing-failure';
	import { browser } from '$app/environment';
	import { page } from '$app/state';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import PageNotice from '$lib/components/page-notice.svelte';
	import RefreshButton from '$lib/components/refresh-button.svelte';
	import { onMount } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { z } from 'zod';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import AnimatedHeight from '$lib/components/animated-height.svelte';
	import FileBrowserList, { type FileBrowserEntry } from '$lib/components/file-browser-list.svelte';
	import { invokeTool, ToolRefused } from '$lib/public-api-call';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import { categoryName, dataRoomTemplate } from '$lib/data-room/model';
	import {
		dataRoomFolderEntries,
		documentCategoryLabel,
		documentFileName,
		type DataRoomDocument
	} from '$lib/data-room/browser';
	import { dataRoomText } from '$lib/data-room/text';
	import { isEmptyCompany, type DataRoomCompany } from '$lib/data-room/company';
	import { dataRoomCompanyText } from '$lib/data-room/company-text';
	import CurrencySwitcher from '$lib/components/currency-switcher.svelte';
	import CompanyOverview from '$lib/data-room/company-overview.svelte';
	import FolderBreadcrumb from '$lib/data-room/folder-breadcrumb.svelte';
	import { inPageBack } from '$lib/components/page-back.svelte';
	import DocumentViewer from '$lib/data-room/document-viewer.svelte';
	import { previewSourceOf, type ViewerDocument } from '$lib/data-room/viewer';
	import { downloadFile } from '$lib/files/download';
	import { formatFileSize, formatModified } from '$lib/files/view';
	import ShareLinks from './share-links.svelte';
	import SharePreview from './share-preview.svelte';
	import DocumentPublication from './document-publication.svelte';
	import {
		clearDataRoomSnapshot,
		getCachedSignedURL,
		getDataRoomSnapshot,
		setCachedSignedURL,
		setDataRoomSnapshot,
		type DataRoomRoom
	} from './data-room-cache';
	import { readDataRoom, readDataRoomCompany, readDataRoomDocuments } from './data-room-loader';

	const text = createPageText(dataRoomText);
	const topFolderCount = dataRoomTemplate.categories.filter((category) => category.parent === null).length;
	const cacheScope = page.data.workspaceScope ?? '';
	const cachedSnapshot = getDataRoomSnapshot(cacheScope);
	let room = $state<DataRoomRoom | null>(cachedSnapshot?.room ?? null);
	let documents = $state<DataRoomDocument[] | null>(cachedSnapshot?.documents ?? null);
	let company = $state<DataRoomCompany | null>(cachedSnapshot?.company ?? null);
	let selectedCode = $state('');
	let openID = $state<string | null>(null);
	let isDownloading = $state(false);
	let isRoomPending = $state(!cachedSnapshot?.room);
	let areDocumentsPending = $state(!cachedSnapshot);
	let isCompanyPending = $state(!cachedSnapshot?.company);
	let errorMessage = $state('');
	let loadGeneration = 0;
	const categories = $derived(room?.categories ?? []);
	const companyText = $derived(dataRoomCompanyText[currentLocale.value]);
	const hasCompany = $derived(company !== null && !isEmptyCompany(company));
	const showsCompany = $derived(hasCompany || isCompanyPending);
	const selectedCategory = $derived(categories.find((category) => category.code === selectedCode));
	const parentCategory = $derived(
		categories.find((category) => category.code === selectedCategory?.parent)
	);
	const entries = $derived(
		dataRoomFolderEntries(documents ?? [], categories, selectedCode, currentLocale.value, {
			documentIDs: room?.publicDocumentIDs ?? [],
			tag: text.publicTag
		}).map((entry) => (areDocumentsPending ? { ...entry, entryCount: undefined, isCountPending: true } : entry))
	);
	const loadingRows = $derived(
		selectedCode ? { count: 1, hasCells: true } : { count: topFolderCount, hasCells: false }
	);
	const viewerDocuments = $derived(
		(documents ?? []).filter((document) => document.categoryCode === selectedCode).map(viewerDocumentOf)
	);
	const breadcrumbs = $derived([
		{ code: '', name: companyText.documents },
		...(parentCategory
			? [{ code: parentCategory.code, name: categoryName(parentCategory, currentLocale.value) }]
			: []),
		...(selectedCategory
			? [{ code: selectedCategory.code, name: categoryName(selectedCategory, currentLocale.value) }]
			: [])
	]);

	const categoryAbove = $derived(breadcrumbs.at(-2)?.code);

	$effect(() => {
		const code = categoryAbove;
		if (code !== undefined) return inPageBack.register(() => openCategory(code));
	});

	async function load() {
		const generation = ++loadGeneration;
		isRoomPending = room === null;
		areDocumentsPending = documents === null;
		isCompanyPending = company === null;
		errorMessage = '';
		const outcomes = await Promise.all([
			settleReading(generation, readDataRoom(cacheScope), (answer) => {
				room = answer ?? room;
				isRoomPending = false;
			}),
			settleReading(generation, readDataRoomDocuments(cacheScope), (answer) => {
				documents = answer ?? documents;
				areDocumentsPending = false;
			}),
			settleReading(generation, readDataRoomCompany(cacheScope), (answer) => {
				company = answer ?? company;
				isCompanyPending = false;
			})
		]);
		if (generation !== loadGeneration) return;
		if (outcomes.includes('denied')) forgetDataRoom();
		else if (documents) setDataRoomSnapshot(cacheScope, { room, documents, company });
	}

	async function settleReading<Answer>(
		generation: number,
		reading: Promise<Answer>,
		settle: (answer?: Answer) => void
	): Promise<'answered' | 'failed' | 'denied'> {
		try {
			const answer = await reading;
			if (generation === loadGeneration) settle(answer);
			return 'answered';
		} catch (error) {
			if (generation !== loadGeneration) return 'failed';
			errorMessage = userFacingFailure('Reading the data room failed', error, { failed: text.loadFailed });
			settle();
			return error instanceof ToolRefused && [401, 403].includes(error.status) ? 'denied' : 'failed';
		}
	}

	function forgetDataRoom() {
		clearDataRoomSnapshot(cacheScope);
		room = null;
		documents = null;
		company = null;
	}

	function viewerDocumentOf(document: DataRoomDocument): ViewerDocument {
		const details: [string, string][] = [
			[text.category, documentCategoryLabel(document, categories, currentLocale.value)],
			[text.date, document.date ?? ''],
			[text.documentNumber, document.documentNumber ?? ''],
			[text.counterpart, document.counterpart ?? ''],
			[text.status, document.status ?? ''],
			[text.tags, document.tags.join(' · ')],
			[text.size, document.sizeBytes === null ? '' : formatFileSize(document.sizeBytes)],
			[text.created, formatModified(document.createdAt, currentLocale.value)],
			[text.modified, formatModified(document.updatedAt, currentLocale.value)]
		];
		return {
			id: document.documentID,
			title: document.title,
			fileName: document.storagePath ? documentFileName(document) : null,
			category: documentCategoryLabel(document, categories, currentLocale.value),
			date: document.date ?? '',
			summary: document.summary ?? '',
			details: details.filter(([, value]) => value)
		};
	}

	const inFlightSignedURLs = new Map<string, Promise<string>>();

	async function signedURL(documentID: string, derivedFileName?: string): Promise<string> {
		const cached = getCachedSignedURL(cacheScope, documentID, derivedFileName);
		if (cached) return cached;
		const flightKey = `${cacheScope}\0${documentID}\0${derivedFileName ?? ''}`;
		const existing = inFlightSignedURLs.get(flightKey);
		if (existing) return existing;
		const request = invokeTool('company_document_download', {
			documentHint: documentID,
			...(derivedFileName ? { fileName: derivedFileName } : {})
		}).then((answer) => {
			const url = z.object({ downloadURL: z.string().url() }).parse(answer).downloadURL;
			setCachedSignedURL(cacheScope, documentID, derivedFileName, url);
			return url;
		}).finally(() => {
			if (inFlightSignedURLs.get(flightKey) === request) inFlightSignedURLs.delete(flightKey);
		});
		inFlightSignedURLs.set(flightKey, request);
		return request;
	}

	function prefetchEntry(entry: FileBrowserEntry) {
		if (entry.isDirectory) return;
		const held = documents?.find((candidate) => candidate.documentID === entry.id);
		if (!held?.storagePath) return;
		if (getCachedSignedURL(cacheScope, entry.id)) return;
		void signedURL(entry.id).catch(() => {});
	}

	async function download(document: ViewerDocument) {
		isDownloading = true;
		try {
			await downloadFile(await signedURL(document.id), document.fileName ?? document.title);
		} catch (error) {
			toast.error(userFacingFailure('Downloading the data room document failed', error, { failed: text.loadFailed }));
		} finally {
			isDownloading = false;
		}
	}

	function rememberPublication(documentID: string, isPublic: boolean) {
		if (!room || !documents) return;
		const others = room.publicDocumentIDs.filter((published) => published !== documentID);
		room = { ...room, publicDocumentIDs: isPublic ? [...others, documentID] : others };
		setDataRoomSnapshot(cacheScope, { room, documents, company });
	}

	function openCategory(code: string) {
		selectedCode = code;
		openID = null;
	}
	function openEntry(entry: FileBrowserEntry) {
		if (entry.isDirectory) {
			openCategory(entry.id);
			return;
		}
		openID = entry.id;
	}
	onMount(load);
</script>

<svelte:head><title>{text.title}</title></svelte:head>

<div class="min-h-full w-full">
	{#if errorMessage}
		<PageNotice icon={TriangleAlertIcon} title={errorMessage} action={{ run: load }} />
	{/if}
	<div class="grid max-w-5xl min-w-0 gap-12 p-4 md:p-6">
		<div class="grid min-w-0 gap-4">
			<div class="flex min-h-9 items-center justify-between gap-3">
				{#if selectedCode}<FolderBreadcrumb crumbs={breadcrumbs} onOpen={openCategory} />{:else}<h2 class="text-xl font-semibold">{companyText.documents}</h2>{/if}
				<div class="flex items-center gap-2">
					<RefreshButton label={text.refresh} variant="ghost" size="icon-sm" refresh={load} />
					{#if room || isRoomPending}<SharePreview disabled={!room} /><ShareLinks
							{categories}
							publicFieldCount={room?.fields.filter((field) => field.isPublic).length ?? 0}
							publicDocumentCount={room?.publicDocumentIDs.length ?? 0}
							disabled={!room}
						/>{/if}
				</div>
			</div>
			<AnimatedHeight>
				<FileBrowserList
					{entries}
					isLoading={isRoomPending || areDocumentsPending}
					{loadingRows}
					hasLoadError={Boolean(errorMessage)}
					title={text.title}
					nameLabel={text.name}
					countBadgeVariant="secondary"
					columns={[
						{ label: text.size, width: 'narrow' },
						{ label: text.created, width: 'wide' },
						{ label: text.modified, width: 'wide' }
					]}
					emptyLabel={text.empty}
					selectedID={openID ?? undefined}
					onSelect={openEntry}
					onPrefetch={prefetchEntry}
				/>
			</AnimatedHeight>
		</div>
		{#if showsCompany}
			<section class="grid gap-4" aria-labelledby="data-room-company">
				<div class="flex items-center justify-between gap-3">
					<h2 id="data-room-company" class="text-xl font-semibold">{companyText.company}</h2>
					{#if browser}
						<CurrencySwitcher label={companyText.currency.label} asRecorded={companyText.currency.asRecorded} />
					{:else}
						<div aria-hidden="true" class="flex h-7 items-center px-2.5"><Skeleton class="h-4 w-12" /></div>
					{/if}
				</div>
				{#if company && hasCompany}<CompanyOverview {company} />{:else}
					<div role="status" aria-label={companyText.company} aria-busy="true">
						<div aria-hidden="true" class="grid max-w-[68ch] gap-2">
							<div class="flex h-[1lh] items-center text-lg"><Skeleton class="h-5 w-2/5" /></div>
							<div class="leading-relaxed">
								<div class="flex h-[1lh] items-center"><Skeleton class="h-4 w-full" /></div>
								<div class="flex h-[1lh] items-center"><Skeleton class="h-4 w-4/5" /></div>
							</div>
						</div>
					</div>
				{/if}
			</section>
		{/if}
	</div>
</div>

<DocumentViewer
	documents={viewerDocuments}
	bind:openID
	readSource={(document) =>
		previewSourceOf(document.fileName ?? '', (derivedFileName) => signedURL(document.id, derivedFileName), true)}
	onDownload={download}
	{isDownloading}
	detailsLead={room?.canManage ? publication : undefined}
/>

{#snippet publication(document: ViewerDocument)}
	{@const held = documents?.find((candidate) => candidate.documentID === document.id)}
	{#if held && room}<DocumentPublication document={held} isPublic={room.publicDocumentIDs.includes(held.documentID)} onChange={rememberPublication} />{/if}
{/snippet}
