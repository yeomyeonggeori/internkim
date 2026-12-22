<script lang="ts">
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import NoticeStrip from '$lib/components/notice-strip.svelte';
	import { userFacingFailure } from '$lib/user-facing-failure';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { onMount } from 'svelte';
	import GuestRoom from '$lib/data-room/guest-room.svelte';
	import GuestRoomFrame from '$lib/data-room/guest-room-frame.svelte';
	import type { SharedRoom } from '$lib/data-room/guest-room';
	import { publicDataRoomRead, publicDataRoomDownload, publicDataRoomFile, sharedDataRoomSchema } from '$lib/data-room/guest';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { dataRoomText } from '$lib/data-room/text';
	import { publicWebsitePreviewOf } from '$lib/data-room/website-preview';
	import type { LinkPreview } from '$lib/messenger/messenger-api';

	let { findCompany }: { findCompany: () => Promise<string> } = $props();
	const text = createPageText(dataRoomText);
	let room = $state<SharedRoom | null>(null);
	let companyID = $state('');
	let failure = $state('');
	let websitePreview = $state<LinkPreview | null | undefined>(undefined);

	async function load() {
		failure = '';
		try {
			companyID ||= await findCompany();
			const previewRead = publicWebsitePreviewOf(companyID).catch(() => null);
			room = sharedDataRoomSchema.parse(await publicDataRoomRead(`/api/v1/data-room/${companyID}`));
			void previewRead.then((preview) => (websitePreview = preview));
		} catch (error) {
			failure = userFacingFailure('Loading the shared data room failed', error, { failed: text.loadFailed });
		}
	}

	async function download(documentID: string, fileName: string) {
		failure = '';
		try {
			await publicDataRoomDownload(companyID, documentID, fileName);
		} catch (error) {
			failure = userFacingFailure('Downloading from the shared data room failed', error, { failed: text.loadFailed });
		}
	}

	onMount(load);
</script>

<svelte:head
	><title>{text.sharedRoom}</title><meta name="robots" content="noindex,nofollow" /></svelte:head
>

{#if failure}<NoticeStrip icon={TriangleAlertIcon} title={failure} />{/if}
{#if room}
	<GuestRoom
		{room}
		signFile={(documentID, derivedFileName) => publicDataRoomFile(companyID, documentID, derivedFileName)}
		onDownload={download}
		onRefresh={load}
		websitePreview={websitePreview ?? null}
		isWebsitePreviewPending={websitePreview === undefined}
		isPublished
	/>
{:else if !failure}
	<GuestRoomFrame onRefresh={load}>
		<div role="status" aria-label={text.title} aria-busy="true" class="mx-auto w-full max-w-5xl px-4 py-6">
			<div aria-hidden="true" class="grid gap-4">
				<div class="flex h-8 items-center"><Skeleton class="h-5 w-24" /></div>
				<div class="grid max-w-[68ch] gap-2">
					<div class="flex h-6 items-center"><Skeleton class="h-4 w-full" /></div>
					<div class="flex h-6 items-center"><Skeleton class="h-4 w-11/12" /></div>
					<div class="flex h-6 items-center"><Skeleton class="h-4 w-3/5" /></div>
				</div>
			</div>
		</div>
	</GuestRoomFrame>
{/if}
