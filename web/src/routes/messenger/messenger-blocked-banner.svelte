<script lang="ts">
	import { Button } from '$lib/components/ui/button/index.js';
	import { channelText } from '$lib/i18n/channel-text';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import type { BlockablePartner } from '$lib/messenger/blocked-direct-messages';
	import { blockedMembers } from '$lib/messenger/blocked-members.svelte';
	import BanIcon from '@lucide/svelte/icons/ban';
	import { toast } from 'svelte-sonner';

	let { partner }: { partner: BlockablePartner } = $props();

	const text = createPageText(channelText);
	const titleID = $props.id();
	let isUnblocking = $state(false);

	async function unblock(): Promise<void> {
		const unblocked = partner;
		isUnblocking = true;
		try {
			await blockedMembers.unblock(unblocked.memberID);
			toast.success(text.memberUnblocked.replace('{name}', unblocked.name));
		} catch (failure) {
			console.error('a member was not unblocked', { memberID: unblocked.memberID, failure });
			toast.error(text.unblockFailed);
		} finally {
			isUnblocking = false;
		}
	}
</script>

<section aria-labelledby={titleID} class="bg-muted flex flex-col items-center gap-3 border-t px-4 pt-4 pb-[calc(1.5rem+var(--app-safe-bottom))] text-center">
	<h2 id={titleID} class="flex items-center gap-2 text-[15px] font-semibold">
		<BanIcon class="size-4.5 shrink-0" aria-hidden="true" />
		{text.blockedBannerTitle.replace('{name}', partner.name)}
	</h2>
	<p class="text-muted-foreground text-sm">{text.blockedBannerDescription}</p>
	<Button variant="outline" class="w-full max-w-sm" disabled={isUnblocking} onclick={unblock}>{text.unblockMember}</Button>
</section>
