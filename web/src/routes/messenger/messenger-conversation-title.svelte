<script lang="ts">
	import PersonAvatar from '$lib/components/person-avatar.svelte';
	import type { ChannelSummary } from '$lib/components/channel/channel-api';
	import { channelText } from '$lib/i18n/channel-text';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import type { MentionPerson } from '$lib/messenger/mention-candidates';
	import HashIcon from '@lucide/svelte/icons/hash';

	let {
		conversation,
		showPersonProfile
	}: { conversation: ChannelSummary | undefined; showPersonProfile: (person: MentionPerson) => void } = $props();

	const text = createPageText(channelText);
</script>

{#if conversation?.kind === 'dm'}
	{@const directMessage = conversation}
	<button
		type="button"
		class="hover:bg-accent flex min-w-0 cursor-pointer items-center gap-2 rounded-md px-1 py-0.5"
		aria-label={text.personProfile}
		onclick={() =>
			showPersonProfile({
				externalID: directMessage.counterpart?.externalID ?? '',
				memberID: directMessage.counterpart?.memberID,
				name: directMessage.name,
				avatarURL: directMessage.avatarURL
			})}
	>
		<PersonAvatar
			name={directMessage.name}
			seed={directMessage.id}
			image={directMessage.avatarURL ?? ''}
			memberID={directMessage.counterpart?.memberID ?? ''}
			externalID={directMessage.counterpart?.externalID ?? ''}
			class="size-6"
		/>
		<span class="truncate font-semibold">{directMessage.name}</span>
	</button>
{:else}
	{#if conversation}
		<HashIcon class="text-muted-foreground size-5 shrink-0" />
	{/if}
	<span class="truncate font-semibold">{conversation?.name ?? text.messenger}</span>
{/if}
