<script lang="ts">
	import { userFacingFailure } from '$lib/user-facing-failure';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import {
		finishHandoff,
		sendHandoffInputs,
		watchHandoff,
		type FinishingOutcome,
		type HandoffWatch
	} from '$lib/browser-handoff/handoff-api';
	import type { HandoffEvent, HandoffOutcome } from '$lib/browser-handoff/handoff-event';
	import { handoffConversationPathOf, type HandoffConversation } from '$lib/browser-handoff/handoff-conversation';
	import type { HandoffInput, ScreenFrame, Viewport } from '$lib/browser-handoff/handoff-input';
	import { HandoffInputQueue } from '$lib/browser-handoff/handoff-input-queue';
	import { Button } from '$lib/components/ui/button';
	import * as Empty from '$lib/components/ui/empty';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { onHandoffEvent } from '$lib/host-bridge';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import ArrowLeftIcon from '@lucide/svelte/icons/arrow-left';
	import CheckIcon from '@lucide/svelte/icons/check';
	import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
	import CircleXIcon from '@lucide/svelte/icons/circle-x';
	import ClockIcon from '@lucide/svelte/icons/clock';
	import GlobeIcon from '@lucide/svelte/icons/globe';
	import KeyboardIcon from '@lucide/svelte/icons/keyboard';
	import MonitorIcon from '@lucide/svelte/icons/monitor';
	import MonitorOffIcon from '@lucide/svelte/icons/monitor-off';
	import RotateCwIcon from '@lucide/svelte/icons/rotate-cw';
	import ShieldAlertIcon from '@lucide/svelte/icons/shield-alert';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import WifiOffIcon from '@lucide/svelte/icons/wifi-off';
	import XIcon from '@lucide/svelte/icons/x';
	import { onMount } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { screenPathOf } from '$lib/app-shell';
	import { companySlugOf } from '$lib/company-path';
	import HandoffScreen from '../handoff-screen.svelte';
	import RedirectConsent from '../redirect-consent.svelte';
	import SecretEntry from '../secret-entry.svelte';
	import { shownAddressOf } from '../shown-address';
	import { handoffText } from '../text';

	type Phase =
		| { name: 'connecting' }
		| { name: 'watching'; watch: HandoffWatch }
		| { name: 'missing' }
		| { name: 'refused' }
		| { name: 'unreachable' }
		| { name: 'failed' }
		| { name: 'ended'; outcome: HandoffOutcome };

	const text = createPageText(handoffText);
	const watchRenewalMilliseconds = 15_000;
	const resizeSettleMilliseconds = 250;
	const troubleShownMilliseconds = 8_000;
	const inputFailureToastID = 'browser-handoff-input';
	const handoffID = page.params.id ?? '';
	const inputs = new HandoffInputQueue((batch) => sendHandoffInputs(handoffID, batch), reportInputFailure);

	let phase = $state<Phase>({ name: 'connecting' });
	let conversation = $state<HandoffConversation | null>(null);
	let frame = $state<ScreenFrame | null>(null);
	let pageAddress = $state('');
	let trouble = $state('');
	let troubleTimer: ReturnType<typeof setTimeout> | undefined;
	let isFinishing = $state(false);
	let screen = $state<HandoffScreen>();
	let wantedViewport: Viewport | null = null;
	let resizeTimer: ReturnType<typeof setTimeout> | undefined;
	const isScreenShown = $derived(phase.name === 'connecting' || phase.name === 'watching');

	onMount(() => {
		const stopListening = onHandoffEvent(receive);
		void keepWatching();
		const renewal = setInterval(() => {
			if (phase.name === 'watching') void keepWatching();
		}, watchRenewalMilliseconds);
		return () => {
			stopListening();
			clearInterval(renewal);
			clearTimeout(resizeTimer);
			clearTimeout(troubleTimer);
		};
	});

	async function keepWatching(): Promise<void> {
		try {
			const answer = await watchHandoff(handoffID, wantedViewport);
			if (answer.state === 'watching') conversation = answer.watch.conversation;
			if (answer.state === 'missing') conversation = answer.conversation;
			if (phase.name === 'ended') return;
			if (answer.state !== 'failed') {
				phase = answer.state === 'watching' ? { name: 'watching', watch: answer.watch } : { name: answer.state };
				return;
			}
			console.warn('the device could not show the browser handoff', answer.reason);
			if (phase.name !== 'watching') phase = { name: 'failed' };
		} catch (failure) {
			console.warn('the browser handoff could not be watched', failure);
			if (phase.name !== 'watching') phase = { name: 'unreachable' };
		}
	}

	function reconnect(): void {
		phase = { name: 'connecting' };
		void keepWatching();
	}

	function followScreenSize(area: Viewport): void {
		wantedViewport = area;
		clearTimeout(resizeTimer);
		resizeTimer = setTimeout(() => {
			if (isScreenShown) void keepWatching();
		}, resizeSettleMilliseconds);
	}

	function receive(event: HandoffEvent): void {
		if (event.handoffID !== handoffID) return;
		if (event.kind === 'ended') return endAs(event.outcome);
		if (event.kind === 'trouble') {
			showTrouble(event.reason);
			return;
		}
		frame = { image: `data:image/jpeg;base64,${event.image}`, width: event.width, height: event.height, fields: event.fields };
		if (event.url) pageAddress = shownAddressOf(event.url);
	}

	function send(input: HandoffInput): void {
		if (phase.name !== 'watching') return;
		inputs.push(input);
	}

	function showTrouble(reason: string): void {
		trouble = reason;
		clearTimeout(troubleTimer);
		troubleTimer = setTimeout(() => (trouble = ''), troubleShownMilliseconds);
	}

	function reportInputFailure(failure: unknown): void {
		toast.error(userFacingFailure('the browser handoff did not take the input', failure, { failed: text.inputFailed }), { id: inputFailureToastID });
	}

	async function finish(outcome: FinishingOutcome): Promise<void> {
		isFinishing = true;
		try {
			await finishHandoff(handoffID, outcome);
			endAs(outcome);
		} catch (failure) {
			console.warn('the browser handoff could not be finished', failure);
			toast.error(text.finishFailed);
		} finally {
			isFinishing = false;
		}
	}

	function endAs(outcome: HandoffOutcome): void {
		const wasTakenOver = phase.name === 'watching' && phase.watch.isTakenOver;
		phase = { name: 'ended', outcome };
		if (wasTakenOver) void goto(screenPathOf(page.url.pathname), { replaceState: true });
	}

	function expiryTimeOf(watch: HandoffWatch): string {
		const time = new Date(watch.expiresAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
		return text.expiresAt.replace('{time}', time);
	}

	function endedTitleOf(outcome: HandoffOutcome): string {
		if (outcome === 'done') return text.endedCompletedTitle;
		if (outcome === 'abandoned') return text.endedAbandonedTitle;
		return text.endedExpiredTitle;
	}

	function endedDescriptionOf(outcome: HandoffOutcome): string {
		if (outcome === 'done') return text.endedCompletedDescription;
		if (outcome === 'abandoned') return text.endedAbandonedDescription;
		return text.endedExpiredDescription;
	}
</script>

<svelte:head>
	<title>{text.pageTitle}</title>
	<meta name="description" content={text.linkDescription} />
</svelte:head>

{#if phase.name === 'watching' && phase.watch.place === 'secret'}
	<main class="flex w-full flex-1 items-center justify-center px-4 py-4" aria-label={phase.watch.requirement?.purpose ?? text.secretMalformedTitle}>
		{#if phase.watch.requirement}
			<SecretEntry
				requirement={phase.watch.requirement}
				expiresText={expiryTimeOf(phase.watch)}
				{isFinishing}
				onKept={() => finish('done')}
				onAbandon={() => finish('abandoned')}
			/>
		{:else}
			<Empty.Root>
				<Empty.Header>
					<Empty.Media variant="icon"><ShieldAlertIcon /></Empty.Media>
					<Empty.Title>{text.secretMalformedTitle}</Empty.Title>
					<Empty.Description>{text.secretMalformedDescription}</Empty.Description>
				</Empty.Header>
				<Empty.Content>
					<Button variant="outline" size="sm" disabled={isFinishing} onclick={() => finish('abandoned')}>
						<XIcon data-icon="inline-start" />
						{text.abandon}
					</Button>
				</Empty.Content>
			</Empty.Root>
		{/if}
	</main>
{:else if phase.name === 'watching' && phase.watch.place === 'redirect'}
	<main class="flex w-full flex-1 items-center justify-center px-4 py-4" aria-label={phase.watch.redirect?.server ?? text.redirectMalformedTitle}>
		{#if phase.watch.redirect}
			<RedirectConsent redirect={phase.watch.redirect} expiresText={expiryTimeOf(phase.watch)} {isFinishing} onAbandon={() => finish('abandoned')} />
		{:else}
			<Empty.Root>
				<Empty.Header>
					<Empty.Media variant="icon"><ShieldAlertIcon /></Empty.Media>
					<Empty.Title>{text.redirectMalformedTitle}</Empty.Title>
					<Empty.Description>{text.redirectMalformedDescription}</Empty.Description>
				</Empty.Header>
				<Empty.Content>
					<Button variant="outline" size="sm" disabled={isFinishing} onclick={() => finish('abandoned')}>
						<XIcon data-icon="inline-start" />
						{text.abandon}
					</Button>
				</Empty.Content>
			</Empty.Root>
		{/if}
	</main>
{:else if phase.name === 'watching' && phase.watch.place === 'desktop'}
	<main class="flex w-full flex-1 items-center justify-center px-4 py-4" aria-label={text.desktopTitle}>
		<Empty.Root>
			<Empty.Header>
				<Empty.Media variant="icon"><MonitorIcon /></Empty.Media>
				<Empty.Title>{phase.watch.step || text.desktopTitle}</Empty.Title>
				<Empty.Description>
					{phase.watch.app ? text.desktopAppDescription.replace('{app}', phase.watch.app) : text.desktopDescription}
				</Empty.Description>
				<p class="flex items-center gap-1 text-xs text-muted-foreground"><ClockIcon class="size-3" />{expiryTimeOf(phase.watch)}</p>
			</Empty.Header>
			<Empty.Content>
				<div class="flex gap-2">
					<Button variant="outline" size="sm" disabled={isFinishing} onclick={() => finish('abandoned')}>
						<XIcon data-icon="inline-start" />
						{text.abandon}
					</Button>
					<Button size="sm" disabled={isFinishing} onclick={() => finish('done')}>
						<CheckIcon data-icon="inline-start" />
						{text.complete}
					</Button>
				</div>
			</Empty.Content>
		</Empty.Root>
	</main>
{:else if isScreenShown}
	{@const watch = phase.name === 'watching' ? phase.watch : null}
	<main class="flex min-h-0 w-full flex-1 flex-col bg-background" aria-label={text.title}>
		<header class="flex h-12 shrink-0 items-center gap-1 border-b px-2">
			<Button variant="ghost" size="icon-sm" aria-label={text.back} disabled={!watch} onclick={() => send({ type: 'history', direction: 'back' })}>
				<ArrowLeftIcon />
			</Button>
			<Button variant="ghost" size="icon-sm" aria-label={text.reload} disabled={!watch} onclick={() => send({ type: 'reload' })}>
				<RotateCwIcon />
			</Button>
			<div class="flex min-w-0 flex-1 flex-col px-1">
				{#if watch}
					<p class="truncate text-sm" title={text.description}>{watch.isTakenOver ? text.takenOverDescription : watch.step || watch.signInOrigin || text.description}</p>
				{:else}
					<div aria-hidden="true" class="flex h-5 items-center"><Skeleton class="h-3.5 w-44 max-w-full" /></div>
				{/if}
				<div class="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
					<ClockIcon class="size-3 shrink-0" />
					{#if watch}
						<span class="shrink-0">{expiryTimeOf(watch)}</span>
					{:else}
						<div aria-hidden="true" class="flex h-4 items-center"><Skeleton class="h-3 w-14" /></div>
					{/if}
					{#if watch && trouble}
						<TriangleAlertIcon class="ml-1.5 size-3 shrink-0 text-destructive" />
						<span class="truncate text-destructive" title={trouble}>{text.slowBrowser}</span>
					{:else if pageAddress}
						<GlobeIcon class="ml-1.5 size-3 shrink-0" />
						<span class="truncate" title={pageAddress}>{pageAddress}</span>
					{/if}
				</div>
			</div>
			<Button variant="ghost" size="icon-sm" aria-label={text.keyboard} disabled={!watch} onclick={() => screen?.focusKeyboard()}>
				<KeyboardIcon />
			</Button>
			{#if !watch?.isTakenOver}
				<Button variant="ghost" size="sm" disabled={!watch || isFinishing} onclick={() => finish('abandoned')}>
					<XIcon data-icon="inline-start" />
					{text.abandon}
				</Button>
			{/if}
			<Button size="sm" disabled={!watch || isFinishing} onclick={() => finish('done')}>
				<CheckIcon data-icon="inline-start" />
				{watch?.isTakenOver ? text.handBack : text.complete}
			</Button>
		</header>
		<div class="min-h-0 flex-1">
			<HandoffScreen
				bind:this={screen}
				{frame}
				label={text.title}
				waitingText={text.waitingForScreen}
				onInput={send}
				onResize={followScreenSize}
			/>
		</div>
	</main>
{:else}
	<main class="flex w-full flex-1 items-center justify-center px-4 py-4">
		<Empty.Root>
			<Empty.Header>
				<Empty.Media variant="icon">
					{#if phase.name === 'ended'}
						{#if phase.outcome === 'done'}<CircleCheckIcon />{:else}<CircleXIcon />{/if}
					{:else if phase.name === 'refused'}
						<ShieldAlertIcon />
					{:else if phase.name === 'unreachable'}
						<WifiOffIcon />
					{:else}
						<MonitorOffIcon />
					{/if}
				</Empty.Media>
				{#if phase.name === 'ended'}
					<Empty.Title>{endedTitleOf(phase.outcome)}</Empty.Title>
					<Empty.Description>{endedDescriptionOf(phase.outcome)}</Empty.Description>
				{:else if phase.name === 'refused'}
					<Empty.Title>{text.refusedTitle}</Empty.Title>
					<Empty.Description>{text.refusedDescription}</Empty.Description>
				{:else if phase.name === 'unreachable'}
					<Empty.Title>{text.unreachableTitle}</Empty.Title>
					<Empty.Description>{text.unreachableDescription}</Empty.Description>
				{:else if phase.name === 'failed'}
					<Empty.Title>{text.failedTitle}</Empty.Title>
					<Empty.Description>{text.failedDescription}</Empty.Description>
				{:else}
					<Empty.Title>{text.missingTitle}</Empty.Title>
					<Empty.Description>{text.missingDescription}</Empty.Description>
				{/if}
			</Empty.Header>
			<Empty.Content>
				<div class="flex gap-2">
					{#if conversation}
						<Button size="sm" href={handoffConversationPathOf(companySlugOf(page.url.pathname), conversation)}>
							<ArrowLeftIcon data-icon="inline-start" />
							{text.returnToConversation}
						</Button>
					{:else}
						<Button variant="outline" size="sm" href="/">{text.leave}</Button>
					{/if}
					{#if phase.name === 'unreachable' || phase.name === 'failed'}
						<Button size="sm" onclick={reconnect}>
							<RotateCwIcon data-icon="inline-start" />
							{text.retry}
						</Button>
					{/if}
				</div>
			</Empty.Content>
		</Empty.Root>
	</main>
{/if}
