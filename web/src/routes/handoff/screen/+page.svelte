<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { handoffPathOf } from '$lib/app-shell';
	import type { ScreenFrame } from '$lib/browser-handoff/handoff-input';
	import { takeScreenOver, watchScreen, type ScreenAnswer } from '$lib/browser-handoff/screen-api';
	import type { ScreenEvent, ShownStep } from '$lib/browser-handoff/screen-event';
	import { Button } from '$lib/components/ui/button';
	import * as Empty from '$lib/components/ui/empty';
	import { onScreenEvent } from '$lib/host-bridge';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import ArrowLeftIcon from '@lucide/svelte/icons/arrow-left';
	import HandIcon from '@lucide/svelte/icons/hand';
	import MonitorIcon from '@lucide/svelte/icons/monitor';
	import MonitorOffIcon from '@lucide/svelte/icons/monitor-off';
	import RotateCwIcon from '@lucide/svelte/icons/rotate-cw';
	import { onMount } from 'svelte';
	import { toast } from 'svelte-sonner';
	import HandoffScreen from '../handoff-screen.svelte';
	import { shownAddressOf } from '../shown-address';
	import StepHighlight from './step-highlight.svelte';
	import { activityOf } from './activity';
	import { screenText } from './text';

	type Phase = { name: 'watching' } | { name: 'closed' } | { name: 'failed'; reason: string };

	const text = createPageText(screenText);
	const renewalMilliseconds = 15_000;
	const lookAgainMilliseconds = 3_000;
	const followMilliseconds = 400;
	const highlightLingersMilliseconds = 1_200;

	let phase = $state<Phase>({ name: 'watching' });
	let frame = $state<ScreenFrame | null>(null);
	let address = $state('');
	let step = $state<ShownStep | null>(null);
	let isTakingOver = $state(false);
	let isGone = false;
	let watchTimer: ReturnType<typeof setTimeout> | undefined;
	let highlightTimer: ReturnType<typeof setTimeout> | undefined;

	onMount(() => {
		const stopListening = onScreenEvent(receive);
		void keepWatching();
		return () => {
			isGone = true;
			stopListening();
			clearTimeout(watchTimer);
			clearTimeout(highlightTimer);
		};
	});

	async function keepWatching(): Promise<void> {
		clearTimeout(watchTimer);
		const answer = await watchScreen().catch((failure: unknown): ScreenAnswer => ({ state: 'failed', reason: reasonOf(failure) }));
		if (isGone) return;
		follow(answer);
		watchAgainIn(answer.state === 'watching' ? renewalMilliseconds : lookAgainMilliseconds);
	}

	function watchAgainIn(milliseconds: number): void {
		clearTimeout(watchTimer);
		watchTimer = setTimeout(() => void keepWatching(), milliseconds);
	}

	function follow(answer: ScreenAnswer): void {
		if (answer.state === 'taken') return void goto(handoffPathOf(page.url.pathname, answer.handoffID), { replaceState: true });
		if (answer.state !== 'watching') forgetThePicture();
		phase = answer.state === 'failed' ? { name: 'failed', reason: answer.reason } : { name: answer.state };
	}

	function forgetThePicture(): void {
		frame = null;
		step = null;
		address = '';
	}

	function receive(event: ScreenEvent): void {
		if (event.kind === 'closed') return watchAgainIn(followMilliseconds);
		if (event.kind === 'step') return highlight(event.step);
		frame = { image: `data:image/jpeg;base64,${event.image}`, width: event.width, height: event.height, fields: [] };
		address = shownAddressOf(event.url);
	}

	function highlight(shown: ShownStep): void {
		clearTimeout(highlightTimer);
		step = shown.isDone && !shown.box && step?.command === shown.command ? { ...step, isDone: true } : shown;
		if (shown.isDone) highlightTimer = setTimeout(() => (step = null), highlightLingersMilliseconds);
	}

	async function takeOver(): Promise<void> {
		isTakingOver = true;
		try {
			const answer = await takeScreenOver();
			if (answer.state === 'failed') throw new Error(answer.reason);
			follow(answer);
		} catch (failure) {
			console.warn('the browser was not taken over', failure);
			toast.error(text.takeOverFailed, { description: reasonOf(failure) });
		} finally {
			isTakingOver = false;
		}
	}

	function reasonOf(failure: unknown): string {
		return failure instanceof Error ? failure.message : String(failure);
	}

	function leave(): void {
		if (history.length > 1) history.back();
		else void goto('/');
	}
</script>

<svelte:head>
	<title>{text.pageTitle}</title>
</svelte:head>

<main class="flex min-h-0 w-full flex-1 flex-col bg-background" aria-label={text.title}>
	<header class="flex h-12 shrink-0 items-center gap-1 border-b px-2">
		<Button variant="ghost" size="icon-sm" aria-label={text.leave} onclick={leave}><ArrowLeftIcon /></Button>
		<div class="flex min-w-0 flex-1 flex-col px-1">
			<p class="truncate text-sm">{text.title}</p>
			<p class="flex min-w-0 gap-2 text-xs text-muted-foreground">
				<span class="truncate" title={address}>{address}</span>
				{#if step}<span role="status" class="shrink-0 text-foreground">{text[activityOf(step.command)]}</span>{/if}
			</p>
		</div>
		{#if phase.name === 'watching'}
			<Button size="sm" disabled={isTakingOver || !frame} title={text.takeOverHint} onclick={takeOver}>
				<HandIcon data-icon="inline-start" />
				{text.takeOver}
			</Button>
		{/if}
	</header>
	{#if phase.name === 'watching'}
		<div class="min-h-0 flex-1">
			<HandoffScreen {frame} label={text.title} waitingText={text.waitingForScreen} onInput={() => undefined} onResize={() => undefined}>
				{#snippet overlay(image, shown)}
					{#if step}<StepHighlight {step} label={text[activityOf(step.command)]} {image} frame={shown} />{/if}
				{/snippet}
			</HandoffScreen>
		</div>
	{:else}
		<div class="flex flex-1 items-center justify-center p-4">
			<Empty.Root>
				<Empty.Header>
					<Empty.Media variant="icon">{#if phase.name === 'closed'}<MonitorIcon />{:else}<MonitorOffIcon />{/if}</Empty.Media>
					<Empty.Title>{phase.name === 'closed' ? text.closedTitle : text.failedTitle}</Empty.Title>
					<Empty.Description>{phase.name === 'closed' ? text.closedDescription : text.failedDescription}</Empty.Description>
					{#if phase.name === 'failed'}<p class="font-mono text-xs break-words text-muted-foreground">{phase.reason}</p>{/if}
				</Empty.Header>
				{#if phase.name === 'failed'}
					<Empty.Content>
						<Button size="sm" onclick={() => void keepWatching()}><RotateCwIcon data-icon="inline-start" />{text.retry}</Button>
					</Empty.Content>
				{/if}
			</Empty.Root>
		</div>
	{/if}
</main>
