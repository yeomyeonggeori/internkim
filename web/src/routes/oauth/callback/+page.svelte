<script lang="ts">
	import { replaceState } from '$app/navigation';
	import { page } from '$app/state';
	import { consentCallbackOf, finishConnection, type FinishedConnection } from '$lib/browser-handoff/handoff-api';
	import { handoffConversationPathOf } from '$lib/browser-handoff/handoff-conversation';
	import { Button } from '$lib/components/ui/button';
	import * as Empty from '$lib/components/ui/empty';
	import { Spinner } from '$lib/components/ui/spinner';
	import WebAuthGate from '$lib/components/web-auth-gate.svelte';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
	import CircleXIcon from '@lucide/svelte/icons/circle-x';
	import ArrowLeftIcon from '@lucide/svelte/icons/arrow-left';
	import RotateCwIcon from '@lucide/svelte/icons/rotate-cw';
	import ShieldAlertIcon from '@lucide/svelte/icons/shield-alert';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import { callbackText } from './text';

	type Phase =
		| { name: 'finishing' }
		| { name: 'finished'; finished: FinishedConnection }
		| { name: 'unreadable' }
		| { name: 'failed'; reason: string };

	let { data } = $props();

	const text = createPageText(callbackText);
	const callback = consentCallbackOf(page.url.searchParams);
	let phase = $state<Phase>(callback ? { name: 'finishing' } : { name: 'unreadable' });
	let isAsking = false;
	const conversation = $derived(phase.name === 'finished' ? phase.finished.conversation : null);

	$effect(() => {
		if (data.session?.authenticated && phase.name === 'finishing' && !isAsking) void finish();
	});

	async function finish(): Promise<void> {
		if (!callback) return;
		isAsking = true;
		try {
			const finished = await finishConnection(callback);
			replaceState(page.url.pathname, {});
			phase = { name: 'finished', finished };
		} catch (failure) {
			console.warn('the connection could not be finished', failure);
			phase = { name: 'failed', reason: failure instanceof Error ? failure.message : String(failure) };
		} finally {
			isAsking = false;
		}
	}

	function titleOf({ ending }: FinishedConnection): string {
		if (ending === 'done') return text.doneTitle;
		if (ending === 'abandoned') return text.abandonedTitle;
		if (ending === 'refused') return text.refusedTitle;
		return text.missingTitle;
	}

	function descriptionOf({ ending }: FinishedConnection): string {
		if (ending === 'done') return text.doneDescription;
		if (ending === 'abandoned') return text.abandonedDescription;
		if (ending === 'refused') return text.refusedDescription;
		return text.missingDescription;
	}
</script>

<svelte:head>
	<title>{text.pageTitle}</title>
</svelte:head>

<main class="flex min-h-dvh flex-1 items-center justify-center p-4 sm:p-6">
	<WebAuthGate session={data.session} returnPath={page.url.pathname + page.url.search}>
		<Empty.Root>
			<Empty.Header>
				<Empty.Media variant="icon">
					{#if phase.name === 'finishing'}
						<Spinner />
					{:else if phase.name === 'finished' && phase.finished.ending === 'done'}
						<CircleCheckIcon />
					{:else if phase.name === 'finished' && phase.finished.ending === 'refused'}
						<ShieldAlertIcon />
					{:else if phase.name === 'failed'}
						<TriangleAlertIcon />
					{:else}
						<CircleXIcon />
					{/if}
				</Empty.Media>
				{#if phase.name === 'finishing'}
					<Empty.Title>{text.finishingTitle}</Empty.Title>
					<Empty.Description>{text.finishingDescription}</Empty.Description>
				{:else if phase.name === 'finished'}
					<Empty.Title>{titleOf(phase.finished)}</Empty.Title>
					<Empty.Description>{descriptionOf(phase.finished)}</Empty.Description>
				{:else if phase.name === 'unreadable'}
					<Empty.Title>{text.unreadableTitle}</Empty.Title>
					<Empty.Description>{text.unreadableDescription}</Empty.Description>
				{:else}
					<Empty.Title>{text.failedTitle}</Empty.Title>
					<Empty.Description>{text.failedDescription}</Empty.Description>
					<p class="font-mono text-xs break-words text-muted-foreground">{phase.reason}</p>
				{/if}
			</Empty.Header>
			{#if phase.name !== 'finishing'}
				<Empty.Content>
					<div class="flex gap-2">
						{#if conversation}
							<Button size="sm" href={handoffConversationPathOf('', conversation)}>
								<ArrowLeftIcon data-icon="inline-start" />
								{text.returnToConversation}
							</Button>
						{:else}
							<Button variant="outline" size="sm" href="/">{text.leave}</Button>
						{/if}
						{#if phase.name === 'failed'}
							<Button size="sm" onclick={() => (phase = { name: 'finishing' })}>
								<RotateCwIcon data-icon="inline-start" />
								{text.retry}
							</Button>
						{/if}
					</div>
				</Empty.Content>
			{/if}
		</Empty.Root>
	</WebAuthGate>
</main>
