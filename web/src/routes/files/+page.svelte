<script lang="ts">
	import RefreshButton from '$lib/components/refresh-button.svelte';
	import { onMount } from 'svelte';
	import * as Breadcrumb from '$lib/components/ui/breadcrumb';
	import * as FileDropZone from '$lib/components/ui/file-drop-zone';
	import { Button, buttonVariants } from '$lib/components/ui/button';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { Spinner } from '$lib/components/ui/spinner';
	import FileBrowserList, { type FileBrowserEntry } from '$lib/components/file-browser-list.svelte';
	import FileBrowserPreview from '$lib/components/file-browser-preview.svelte';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import UploadIcon from '@lucide/svelte/icons/upload';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import { followPageTrail } from '$lib/components/page-back.svelte';
	import PageNotice from '$lib/components/page-notice.svelte';
	import PageScroll from '$lib/components/page-scroll.svelte';
	import FileDetail from './file-detail.svelte';
	import { getFilesState } from './files-context.svelte';
	import { formatFileSize, formatModified } from '$lib/files/view';
	import { filesText } from './text';

	const text = createPageText(filesText);
	const files = getFilesState();
	let isDraggingOver = $state(false);
	const hasLocation = $derived(files.currentRoot !== null || files.isLoading);
	const entries = $derived(
		[...files.currentEntries]
			.sort(
				(first, second) =>
					Number(second.isDirectory) - Number(first.isDirectory) ||
					first.name.localeCompare(second.name)
			)
			.map((entry) => ({
				id: entry.agentPath,
				name: entry.name,
				isDirectory: entry.isDirectory,
				entryCount: entry.entryCount,
				cells: [
					entry.isDirectory ? '' : formatFileSize(entry.size),
					formatModified(entry.modifiedAt, currentLocale.value)
				]
			}))
	);

	followPageTrail(() => files.breadcrumbs.map(({ path }) => path), openFolderAbove);

	function openFolderAbove() {
		const folderAbove = files.breadcrumbs.at(-2);
		if (folderAbove) void files.openDirectory(folderAbove.path);
	}

	function openEntry(entry: FileBrowserEntry) {
		const selected = files.currentEntries.find((candidate) => candidate.agentPath === entry.id);
		if (!selected) return;
		if (selected.isDirectory) void files.openDirectory(selected.agentPath);
		else files.selectFile(selected);
	}

	onMount(() => {
		if (files.roots.length === 0) void files.loadRoots();
		else void files.revalidate();
	});

	function handleDrop(event: DragEvent) {
		event.preventDefault();
		isDraggingOver = false;
		if (files.isUploading) return;
		const droppedFiles = Array.from(event.dataTransfer?.files ?? []);
		if (droppedFiles.length > 0) void files.upload(droppedFiles);
	}

	function handleDragLeave(event: DragEvent) {
		if (
			event.relatedTarget instanceof Node &&
			event.currentTarget instanceof Node &&
			event.currentTarget.contains(event.relatedTarget)
		)
			return;
		isDraggingOver = false;
	}
</script>

{#if files.errorMessage}
	<PageNotice icon={TriangleAlertIcon} title={files.errorMessage} action={{ run: () => files.reload() }} />
{/if}
<PageScroll>
	<div class="p-4 sm:p-6">
		<FileDropZone.Root onUpload={(uploaded) => files.upload(uploaded)} disabled={files.isUploading}>
			<div class="flex flex-col gap-4">
				<div class="flex min-w-0 flex-wrap items-center gap-2 md:flex-nowrap md:items-end md:justify-between {hasLocation ? '' : 'max-md:hidden'}">
					<Breadcrumb.Root class="min-w-0 max-w-full overflow-x-auto max-md:order-last max-md:basis-full {files.breadcrumbs.length > 1 ? '' : 'max-md:hidden'}">
						<Breadcrumb.List class="w-max flex-nowrap">
							{#if files.isLoading && files.breadcrumbs.length === 0}
								<Breadcrumb.Item aria-hidden="true" class="h-5"><Skeleton class="h-4 w-10" /></Breadcrumb.Item>
							{/if}
							{#each files.breadcrumbs as crumb, index (crumb.path)}
								{#if index > 0}<Breadcrumb.Separator />{/if}
								<Breadcrumb.Item>
									{#if index === files.breadcrumbs.length - 1}<Breadcrumb.Page
											>{crumb.label}</Breadcrumb.Page
										>
									{:else}<Breadcrumb.Link onclick={() => files.openDirectory(crumb.path)}
											>{crumb.label}</Breadcrumb.Link
										>{/if}
								</Breadcrumb.Item>
							{/each}
						</Breadcrumb.List>
					</Breadcrumb.Root>
					<div class="ml-auto flex shrink-0 items-center gap-2">
						<RefreshButton label={text.refresh} variant="ghost" size="icon-sm" refresh={() => files.reload()} />
						<FileDropZone.Trigger class={buttonVariants({ size: 'sm' })}>
							{#if files.isUploading}<Spinner />{:else}<UploadIcon />{/if}
							{files.isUploading ? `${text.uploading} ${Math.floor(files.uploadedFraction * 100)}%` : text.upload}
						</FileDropZone.Trigger>
					</div>
				</div>
				<div class="flex items-start gap-4">
					<div
						role="region"
						aria-label={text.title}
						class="relative min-w-0 flex-1"
						ondragenter={() => (isDraggingOver = true)}
						ondragover={(event) => event.preventDefault()}
						ondragleave={handleDragLeave}
						ondrop={handleDrop}
					>
						<FileBrowserList
							{entries}
							title={text.title}
							nameLabel={text.name}
							columns={[
								{ label: text.size, width: 'narrow' },
								{ label: text.modified, width: 'wide' }
							]}
							emptyLabel={text.empty}
							selectedID={files.selectedFile?.agentPath}
							isLoading={files.isAwaitingEntries}
							loadingRows={{ count: files.knownEntryCount ?? 3, hasCells: true }}
							hasLoadError={Boolean(files.errorMessage)}
							onSelect={openEntry}
						/>
						{#if isDraggingOver}<div
								class="bg-primary/5 text-primary pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-primary backdrop-blur-[1px]"
							>
								<UploadIcon /><span class="text-sm font-medium">{text.dropHint}</span>
							</div>{/if}
					</div>
					<FileBrowserPreview
						isOpen={files.selectedFile !== null}
						title={files.selectedFile?.name ?? text.title}
						onClose={() => files.clearSelection()}
					>
						{#if files.selectedFile}<FileDetail
								file={files.selectedFile}
								onClose={() => files.clearSelection()}
							/>{/if}
					</FileBrowserPreview>
				</div>
			</div>
		</FileDropZone.Root>
	</div>
</PageScroll>
