<script lang="ts">
	import * as AlertDialog from '$lib/components/ui/alert-dialog';
	import { channelText } from '$lib/i18n/channel-text';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import type { BlockablePartner } from '$lib/messenger/blocked-direct-messages';
	import { blockedMembers } from '$lib/messenger/blocked-members.svelte';
	import { toast } from 'svelte-sonner';

	let {
		open = $bindable(false),
		partner
	}: {
		open?: boolean;
		partner: BlockablePartner | undefined;
	} = $props();

	const text = createPageText(channelText);
	let isBlocking = $state(false);

	async function block(): Promise<void> {
		if (!partner) return;
		const blocked = partner;
		isBlocking = true;
		try {
			await blockedMembers.block(blocked);
			open = false;
			toast.success(text.memberBlocked.replace('{name}', blocked.name));
		} catch (failure) {
			console.error('a member was not blocked', { memberID: blocked.memberID, failure });
			toast.error(text.blockFailed);
		} finally {
			isBlocking = false;
		}
	}
</script>

<AlertDialog.Root bind:open>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>{text.blockMemberTitle.replace('{name}', partner?.name ?? '')}</AlertDialog.Title>
			<AlertDialog.Description>
				<ul class="list-disc space-y-1 ps-5 text-start">
					{#each text.blockConsequences as consequence (consequence)}
						<li>{consequence}</li>
					{/each}
				</ul>
			</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel disabled={isBlocking}>{text.cancel}</AlertDialog.Cancel>
			<AlertDialog.Action type="button" variant="destructive" disabled={isBlocking} onclick={block}>{text.blockMember}</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
