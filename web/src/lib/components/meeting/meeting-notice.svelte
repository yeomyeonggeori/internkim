<script lang="ts">
	import ArrowLeftIcon from '@lucide/svelte/icons/arrow-left';
	import CreditCardIcon from '@lucide/svelte/icons/credit-card';
	import Link2OffIcon from '@lucide/svelte/icons/link-2-off';
	import PhoneOffIcon from '@lucide/svelte/icons/phone-off';
	import SearchXIcon from '@lucide/svelte/icons/search-x';
	import VideoOffIcon from '@lucide/svelte/icons/video-off';
	import { Button } from '$lib/components/ui/button';
	import * as Empty from '$lib/components/ui/empty';
	import type { MeetingNoticeKind } from '$lib/meetings/meeting-view';
	import { meetingText } from '$lib/i18n/meeting-text';
	import { createPageText } from '$lib/i18n/page-text.svelte';

	let { kind, onBack, onRejoin }: { kind: MeetingNoticeKind; onBack?: () => void; onRejoin?: () => void } = $props();

	const text = createPageText(meetingText);
	const notices = $derived({
		missing: { icon: SearchXIcon, title: text.missingTitle, description: text.missingDescription },
		unpaid: { icon: CreditCardIcon, title: text.unpaidTitle, description: text.unpaidDescription },
		unconfigured: { icon: VideoOffIcon, title: text.unconfiguredTitle, description: '' },
		expired: { icon: Link2OffIcon, title: text.expiredTitle, description: text.expiredDescription },
		left: { icon: PhoneOffIcon, title: text.leftTitle, description: '' }
	});
	const notice = $derived(notices[kind]);
</script>

<Empty.Root>
	<Empty.Header>
		<Empty.Media variant="icon"><notice.icon /></Empty.Media>
		<Empty.Title>{notice.title}</Empty.Title>
		{#if notice.description}<Empty.Description>{notice.description}</Empty.Description>{/if}
	</Empty.Header>
	{#if onBack || onRejoin}
		<Empty.Content class="flex-row justify-center">
			{#if onBack}<Button variant="outline" onclick={onBack}><ArrowLeftIcon />{text.back}</Button>{/if}
			{#if onRejoin}<Button onclick={onRejoin}>{text.rejoin}</Button>{/if}
		</Empty.Content>
	{/if}
</Empty.Root>
