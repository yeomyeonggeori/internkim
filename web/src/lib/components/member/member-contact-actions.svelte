<script lang="ts">
	import MailIcon from '@lucide/svelte/icons/mail';
	import MessageCircleIcon from '@lucide/svelte/icons/message-circle';
	import PhoneIcon from '@lucide/svelte/icons/phone';
	import { page } from '$app/state';
	import { mailComposePathOf } from '$lib/app-shell';
	import { Button } from '$lib/components/ui/button';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { cn } from '$lib/utils';
	import type { MemberProfile } from './member-role';
	import { memberText } from './member-text';
	import { signedInMemberID } from './signed-in-member.svelte';

	let {
		member,
		layout,
		onMessage
	}: { member: MemberProfile; layout: 'inline' | 'bar'; onMessage?: () => void } = $props();

	const text = createPageText(memberText);
	const isSelf = $derived(signedInMemberID.is(member.memberID));
	const buttonClass = $derived(layout === 'bar' ? 'h-10 flex-1 rounded-none text-muted-foreground' : 'text-muted-foreground');
</script>

{#if isSelf && layout === 'bar'}
	<div class="text-muted-foreground flex h-10 w-full items-center justify-center border-t text-xs">{text.you}</div>
{:else}
	<div class={cn('flex shrink-0', layout === 'bar' && 'w-full divide-x border-t', isSelf && 'invisible')} aria-hidden={isSelf || undefined}>
		<Button variant="ghost" size="icon" class={buttonClass} disabled={!onMessage} onclick={onMessage} aria-label={text.sendDirectMessage} title={text.sendDirectMessage}>
			<MessageCircleIcon />
		</Button>
		{#if member.phoneNumber}
			<Button variant="ghost" size="icon" class={buttonClass} href={`tel:${member.phoneNumber}`} aria-label={text.callPhone} title={member.phoneNumber}>
				<PhoneIcon />
			</Button>
		{:else}
			<Button variant="ghost" size="icon" class={buttonClass} disabled aria-label={text.noPhoneNumber} title={text.noPhoneNumber}>
				<PhoneIcon />
			</Button>
		{/if}
		<Button variant="ghost" size="icon" class={buttonClass} href={member.email ? mailComposePathOf(page.url.pathname, member.email) : undefined} disabled={!member.email} aria-label={text.sendEmail} title={member.email || text.sendEmail}>
			<MailIcon />
		</Button>
	</div>
{/if}
