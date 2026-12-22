<script lang="ts">
	import type { Component, Snippet } from 'svelte';
	import * as Alert from '$lib/components/ui/alert/index.js';
	import type { AlertVariant } from '$lib/components/ui/alert/index.js';
	import * as Bubble from '$lib/components/ui/bubble/index.js';
	import * as Collapsible from '$lib/components/ui/collapsible/index.js';
	import { channelText } from '$lib/i18n/channel-text';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import type { FailureCause } from '$lib/messenger/failure-cause';
	import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
	import ClockIcon from '@lucide/svelte/icons/clock';
	import UserCogIcon from '@lucide/svelte/icons/user-cog';
	import GaugeIcon from '@lucide/svelte/icons/gauge';
	import WalletIcon from '@lucide/svelte/icons/wallet';
	import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
	import type { MessagePresentation } from './message-presentation';

	type FailureMark = { icon: Component; variant: AlertVariant };

	let {
		text,
		isRawReason = false,
		cause,
		presentation = 'bubble',
		children
	}: { text: string; isRawReason?: boolean; cause?: FailureCause; presentation?: MessagePresentation; children?: Snippet } = $props();

	const channel = createPageText(channelText);
	let isShowingReason = $state(false);

	const causeMarks: Record<FailureCause, FailureMark> = {
		transient: { icon: ClockIcon, variant: 'note' },
		administrator: { icon: UserCogIcon, variant: 'warning' },
		usage_limit: { icon: GaugeIcon, variant: 'warning' },
		no_credits: { icon: WalletIcon, variant: 'warning' }
	};
	const unexplainedMark: FailureMark = { icon: CircleAlertIcon, variant: 'caution' };

	const causeExplanations = $derived<Record<FailureCause, string>>({
		transient: channel.failureCauseTransient,
		administrator: channel.failureCauseAdministrator,
		usage_limit: channel.failureCauseUsageLimit,
		no_credits: channel.failureCauseNoCredits
	});
	const causeExplanation = $derived(cause && causeExplanations[cause]);
	const mark = $derived(cause ? causeMarks[cause] : unexplainedMark);
</script>

{#snippet failureNote()}
	<Alert.Root variant={mark.variant} role="note">
		<mark.icon aria-hidden="true" />
		{#if isRawReason}
			<Alert.Title>{channel.requestNotFinished}</Alert.Title>
			{#if causeExplanation}
				<Alert.Description>{causeExplanation}</Alert.Description>
			{/if}
			<Collapsible.Root bind:open={isShowingReason} class="col-start-2 grid min-w-0">
				<Collapsible.Trigger
					class="text-muted-foreground hover:text-foreground focus-visible:ring-ring/50 mt-1 inline-flex w-fit items-center gap-0.5 rounded-sm text-xs outline-none focus-visible:ring-3"
				>
					{channel.technicalDetails}
					<ChevronDownIcon class={['size-3.5 transition-transform motion-reduce:transition-none', isShowingReason && 'rotate-180']} aria-hidden="true" />
				</Collapsible.Trigger>
				<Collapsible.Content>
					<code
						class="bg-background text-muted-foreground mt-1.5 block max-h-48 overflow-y-auto rounded-md px-2.5 py-2 font-mono text-xs leading-relaxed wrap-anywhere whitespace-pre-wrap"
						>{text}</code
					>
				</Collapsible.Content>
			</Collapsible.Root>
		{:else}
			<Alert.Description class="break-words whitespace-pre-wrap">{text}</Alert.Description>
		{/if}
	</Alert.Root>
{/snippet}

{#if presentation === 'document'}
	<div class="grid w-full min-w-0 grid-cols-1 gap-2">
		{@render failureNote()}
		{@render children?.()}
	</div>
{:else}
	<Bubble.Root class="w-full max-w-[min(80%,32rem)]">
		{@render failureNote()}
		{@render children?.()}
	</Bubble.Root>
{/if}
