<script lang="ts">
	import kimMiniPhoto from '$lib/assets/kimmini.webp';
	import type { VerifiedBoxAnswer } from '$lib/company/box';
	import { Button } from '$lib/components/ui/button';
	import * as Dialog from '$lib/components/ui/dialog';
	import { Spinner } from '$lib/components/ui/spinner';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import MonitorIcon from '@lucide/svelte/icons/monitor';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import {
		CONNECT_POLL_INTERVAL_MS,
		CONNECT_SEARCH_TIMEOUT_MS,
		resolveConnectModalStep,
		SETUP_WIFI_PASSWORD,
		SETUP_WIFI_PREFIX,
		type ConnectModalStep,
		type ConnectNetworkTab
	} from './box-connect-modal';
	import type { BoxList } from './box-list-state.svelte';
	import { shortBoxName } from './box-step';
	import { hostSetupText } from './text';
	import WaitingBox from './waiting-box.svelte';

	let { open = $bindable(false), list }: { open?: boolean; list: BoxList } = $props();

	const text = createPageText(hostSetupText);

	let network = $state<ConnectNetworkTab>('wifi');
	let rawStep = $state<ConnectModalStep>('guide');
	let searchTimedOut = $state(false);
	let isReadingACode = $state(false);
	let wasOpen = false;
	let hasBaseline = false;
	let boxKeysAtOpen = new Set<string>();

	const waiting = $derived(list.boxes.empty);
	const isBusy = $derived(isReadingACode || list.connectingKey !== '');
	const effectiveStep = $derived(
		resolveConnectModalStep({
			currentStep: rawStep,
			waitingCount: waiting.length,
			hasVerified: list.verified !== null,
			searchTimedOut
		})
	);
	const wifiStep2Parts = $derived(text.connectModalWifiStep2.split(/(\{network\}|\{password\})/));
	const title = $derived(
		effectiveStep === 'not-found'
			? text.connectModalNotFoundTitle
			: effectiveStep === 'found'
				? list.verified
					? text.connectModalConfirmTitle
					: text.connectModalFoundTitle
				: text.connectModalTitle
	);

	$effect(() => {
		if (open && !wasOpen) {
			wasOpen = true;
			network = 'wifi';
			rawStep = 'guide';
			searchTimedOut = false;
			hasBaseline = false;
			boxKeysAtOpen = new Set();
		} else if (!open && wasOpen) {
			wasOpen = false;
			hasBaseline = false;
			boxKeysAtOpen = new Set();
		}
	});

	$effect(() => {
		if (!open || !list.hasRead) return;
		const currentKeys = list.boxes.boxes.map((box) => box.publicKey);
		if (!hasBaseline) {
			hasBaseline = true;
			boxKeysAtOpen = new Set(currentKeys);
			return;
		}
		const hasNewBox =
			currentKeys.length > boxKeysAtOpen.size || currentKeys.some((key) => !boxKeysAtOpen.has(key));
		if (hasNewBox) {
			open = false;
		}
	});

	$effect(() => {
		if (!open || effectiveStep !== 'searching') return;
		void list.refresh();
		const poller = setInterval(() => {
			void list.refresh();
		}, CONNECT_POLL_INTERVAL_MS);
		const timeout = setTimeout(() => {
			searchTimedOut = true;
		}, CONNECT_SEARCH_TIMEOUT_MS);
		return () => {
			clearInterval(poller);
			clearTimeout(timeout);
		};
	});

	function startSearch() {
		searchTimedOut = false;
		rawStep = 'searching';
		void list.refresh();
	}

	function goToGuide() {
		searchTimedOut = false;
		rawStep = 'guide';
	}

	function openCodeEntry() {
		searchTimedOut = false;
		rawStep = 'not-found';
	}

	function cancelModal() {
		list.verified = null;
		open = false;
	}

	function cancelVerification() {
		list.verified = null;
	}
</script>

{#snippet stepNumber(n: number)}
	<span class="flex size-5 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-medium text-foreground">
		{n}
	</span>
{/snippet}

{#snippet waitingRows()}
	<div class="divide-y overflow-hidden rounded-lg border">
		{#each waiting as box (box.publicKey)}
			<WaitingBox
				{box}
				isConnecting={list.connectingKey === box.publicKey}
				{isBusy}
				bind:isReadingACode
				onCodeRead={(publicKey, code) => list.connectWithItsOwnCode(publicKey, code)}
				onCodeTyped={(publicKey, code) => list.verify(publicKey, code)}
			/>
		{/each}
	</div>
{/snippet}

{#snippet verification(verified: VerifiedBoxAnswer)}
	<div class="grid gap-3 rounded-lg border p-4">
		<div class="grid gap-1">
			<p class="font-medium">{text.confirmBox.replace('{company}', verified.companyName)}</p>
			<p class="text-[13px] text-muted-foreground">
				{verified.hostName ?? text.foundBox} · <code class="font-mono text-xs">{shortBoxName(verified.publicKey)}</code>
			</p>
			<p class="text-[13px] text-muted-foreground">{text.confirmNetwork.replace('{address}', verified.publicAddress)}</p>
			<p class="text-[13px] text-muted-foreground">{text.confirmMatch.replace('{fingerprint}', shortBoxName(verified.publicKey))}</p>
			{#if list.isServed}
				<p class="text-[13px] text-muted-foreground">{text.confirmAddOrReplace}</p>
			{/if}
		</div>
		<div class="flex flex-wrap justify-end gap-2">
			<Button variant="outline" onclick={cancelVerification} disabled={isBusy}>{text.cancel}</Button>
			{#if list.isServed}
				<Button variant="outline" onclick={() => void list.confirm('replace')} disabled={isBusy}>
					{text.confirmReplace}
				</Button>
			{/if}
			<Button onclick={() => void list.confirm('add')} disabled={isBusy}>
				{list.connectingKey === verified.publicKey
					? text.connecting
					: list.isServed
						? text.confirmAdd
						: text.confirmConnect}
			</Button>
		</div>
	</div>
{/snippet}

<Dialog.Root bind:open>
	<Dialog.Content class="sm:max-w-lg" closeLabel={text.cancel}>
		<Dialog.Header>
			<Dialog.Title>{title}</Dialog.Title>
			{#if effectiveStep === 'found' && !list.verified}
				<Dialog.Description>{text.connectModalFoundSubtitle}</Dialog.Description>
			{/if}
		</Dialog.Header>

		{#if effectiveStep === 'guide'}
			<div class="grid gap-4">
				<div class="overflow-hidden rounded-lg border bg-muted/50">
					<img src={kimMiniPhoto} alt={text.connectModalPhotoAlt} class="aspect-[16/9] w-full object-contain p-3" />
				</div>

				<div role="tablist" aria-label={text.connectModalTitle} class="grid grid-cols-2 rounded-lg bg-muted p-1">
					<button
						type="button"
						role="tab"
						aria-selected={network === 'wifi'}
						class={[
							'rounded-md px-3 py-1.5 text-sm font-medium transition-colors',
							network === 'wifi'
								? 'bg-background text-foreground shadow-xs'
								: 'text-muted-foreground hover:text-foreground'
						]}
						onclick={() => (network = 'wifi')}
					>
						{text.connectModalNetworkWifi}
					</button>
					<button
						type="button"
						role="tab"
						aria-selected={network === 'wired'}
						class={[
							'rounded-md px-3 py-1.5 text-sm font-medium transition-colors',
							network === 'wired'
								? 'bg-background text-foreground shadow-xs'
								: 'text-muted-foreground hover:text-foreground'
						]}
						onclick={() => (network = 'wired')}
					>
						{text.connectModalNetworkWired}
					</button>
				</div>

				<div role="tabpanel" class="grid gap-2.5 text-sm">
					{#if network === 'wifi'}
						<ol class="grid gap-2.5">
							<li class="flex items-start gap-2.5">
								{@render stepNumber(1)}
								<span class="leading-5 text-pretty">{text.connectModalWifiStep1}</span>
							</li>
							<li class="flex items-start gap-2.5">
								{@render stepNumber(2)}
								<span class="leading-5 text-pretty">
									{#each wifiStep2Parts as part, index (index)}
										{#if part === '{network}'}
											<code class="rounded bg-muted px-1 py-0.5 font-mono text-xs">{SETUP_WIFI_PREFIX}</code>
										{:else if part === '{password}'}
											<code class="rounded bg-muted px-1 py-0.5 font-mono text-xs">{SETUP_WIFI_PASSWORD}</code>
										{:else}
											{part}
										{/if}
									{/each}
								</span>
							</li>
							<li class="flex items-start gap-2.5">
								{@render stepNumber(3)}
								<span class="leading-5 text-pretty">{text.connectModalWifiStep3}</span>
							</li>
						</ol>
					{:else}
						<ol class="grid gap-2.5">
							<li class="flex items-start gap-2.5">
								{@render stepNumber(1)}
								<span class="leading-5 text-pretty">{text.connectModalWiredStep1}</span>
							</li>
							<li class="flex items-start gap-2.5">
								{@render stepNumber(2)}
								<span class="leading-5 text-pretty">{text.connectModalWiredStep2}</span>
							</li>
						</ol>
					{/if}
				</div>
			</div>

			<Dialog.Footer class="sm:items-center sm:justify-between">
				<Button variant="link" class="h-auto px-0 text-muted-foreground hover:text-foreground sm:mr-auto" onclick={openCodeEntry}>
					{text.connectModalCodeLink}
				</Button>
				<div class="flex flex-col-reverse gap-2 sm:flex-row">
					<Button variant="outline" onclick={cancelModal}>{text.cancel}</Button>
					<Button onclick={startSearch}>{text.connectModalFind}</Button>
				</div>
			</Dialog.Footer>
		{:else if effectiveStep === 'searching'}
			<div role="status" class="flex flex-col items-center gap-3 rounded-lg border bg-muted/40 px-4 py-10 text-center">
				<Spinner class="size-6" />
				<p class="font-medium">{text.connectModalSearching}</p>
				<p class="max-w-xs text-[13px] leading-5 text-muted-foreground text-pretty">{text.connectModalSearchingHint}</p>
			</div>

			<Dialog.Footer class="sm:items-center sm:justify-between">
				<Button variant="link" class="h-auto px-0 text-muted-foreground hover:text-foreground sm:mr-auto" onclick={openCodeEntry}>
					{text.connectModalCodeLink}
				</Button>
				<Button variant="outline" onclick={goToGuide}>{text.connectModalBack}</Button>
			</Dialog.Footer>
		{:else if effectiveStep === 'found'}
			<div class="grid gap-3">
				{#if list.verified}
					{@render verification(list.verified)}
				{:else if waiting.length > 0}
					{@render waitingRows()}
				{:else}
					<div class="flex items-start gap-3 rounded-lg border bg-muted/40 p-3.5 text-[13px] leading-5 text-muted-foreground">
						<MonitorIcon class="mt-0.5 size-4 shrink-0" />
						<p class="text-pretty">{text.connectModalCodeHelp}</p>
					</div>
				{/if}
				{#if list.errorMessage}
					<p role="alert" class="text-[13px] text-destructive">{list.errorMessage}</p>
				{/if}
			</div>

			<Dialog.Footer class="sm:items-center sm:justify-between">
				<Button variant="link" class="h-auto px-0 text-muted-foreground hover:text-foreground sm:mr-auto" onclick={openCodeEntry}>
					{text.connectModalCodeLink}
				</Button>
				<div class="flex flex-col-reverse gap-2 sm:flex-row">
					<Button variant="outline" onclick={goToGuide} disabled={isBusy}>{text.connectModalBack}</Button>
					{#if !list.verified}
						<Button variant="outline" onclick={startSearch} disabled={isBusy}>{text.connectModalSearchAgain}</Button>
					{/if}
				</div>
			</Dialog.Footer>
		{:else}
			<div class="grid gap-3">
				<div class="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3.5 text-sm">
					<div class="flex items-start gap-2.5">
						<TriangleAlertIcon class="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" />
						<div class="grid gap-1.5">
							<p class="font-medium">{text.connectModalCheckFirst}</p>
							<ul class="list-disc space-y-1 pl-4 text-[13px] leading-5 text-muted-foreground">
								<li>{text.connectModalCheckPower}</li>
								<li>{text.connectModalCheckRouter}</li>
							</ul>
						</div>
					</div>
				</div>

				{#if waiting.length > 0}
					{@render waitingRows()}
				{:else}
					<div class="flex items-start gap-3 rounded-lg border bg-muted/40 p-3.5 text-[13px] leading-5 text-muted-foreground">
						<MonitorIcon class="mt-0.5 size-4 shrink-0" />
						<p class="text-pretty">{text.connectModalCodeHelp}</p>
					</div>
				{/if}

				{#if list.errorMessage}
					<p role="alert" class="text-[13px] text-destructive">{list.errorMessage}</p>
				{/if}
			</div>

			<Dialog.Footer class="sm:items-center sm:justify-between">
				<Button variant="link" class="h-auto px-0 text-muted-foreground hover:text-foreground sm:mr-auto" onclick={goToGuide}>
					{text.connectModalShowGuide}
				</Button>
				<Button onclick={startSearch} disabled={isBusy}>{text.connectModalSearchAgain}</Button>
			</Dialog.Footer>
		{/if}
	</Dialog.Content>
</Dialog.Root>
