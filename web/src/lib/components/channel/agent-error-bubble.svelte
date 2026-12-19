<script lang="ts">
	import type { Component, Snippet } from 'svelte';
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

	type FailureMark = { icon: Component; toneClass: string };

	let {
		text,
		isRawReason = false,
		cause,
		children
	}: { text: string; isRawReason?: boolean; cause?: FailureCause; children?: Snippet } = $props();

	const channel = createPageText(channelText);
	let isShowingReason = $state(false);

	const needsAdministrator = 'text-warning-subtle-foreground';
	const causeMarks: Record<FailureCause, FailureMark> = {
		transient: { icon: ClockIcon, toneClass: 'text-muted-foreground' },
		administrator: { icon: UserCogIcon, toneClass: needsAdministrator },
		usage_limit: { icon: GaugeIcon, toneClass: needsAdministrator },
		no_credits: { icon: WalletIcon, toneClass: needsAdministrator }
	};
	const unexplainedMark: FailureMark = { icon: CircleAlertIcon, toneClass: 'text-destructive' };

	const causeExplanations = $derived<Record<FailureCause, string>>({
		transient: channel.failureCauseTransient,
		administrator: channel.failureCauseAdministrator,
		usage_limit: channel.failureCauseUsageLimit,
		no_credits: channel.failureCauseNoCredits
	});
	const causeExplanation = $derived(cause && causeExplanations[cause]);
	const mark = $derived(cause ? causeMarks[cause] : unexplainedMark);
</script>

<Bubble.Root variant="outline" class="max-w-[min(80%,32rem)]">
	<Bubble.Content class="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2.5">
		<mark.icon class={['mt-[0.1875rem] size-4', mark.toneClass]} aria-hidden="true" />
		{#if isRawReason}
			<Collapsible.Root bind:open={isShowingReason} class="grid min-w-0 gap-0.5">
				<p class="font-medium">{channel.requestNotFinished}</p>
				{#if causeExplanation}
					<p class="text-muted-foreground">{causeExplanation}</p>
				{/if}
				<Collapsible.Trigger
					class="text-muted-foreground hover:text-foreground focus-visible:ring-ring/50 mt-1 inline-flex w-fit items-center gap-0.5 rounded-sm text-xs outline-none focus-visible:ring-3"
				>
					{channel.technicalDetails}
					<ChevronDownIcon class={['size-3.5 transition-transform motion-reduce:transition-none', isShowingReason && 'rotate-180']} aria-hidden="true" />
				</Collapsible.Trigger>
				<Collapsible.Content>
					<code
						class="bg-muted text-muted-foreground mt-1 block max-h-48 overflow-y-auto rounded-md px-2.5 py-2 font-mono text-xs leading-relaxed wrap-anywhere whitespace-pre-wrap"
						>{text}</code
					>
				</Collapsible.Content>
			</Collapsible.Root>
		{:else}
			<p class="break-words whitespace-pre-wrap">{text}</p>
		{/if}
	</Bubble.Content>
	{@render children?.()}
</Bubble.Root>
