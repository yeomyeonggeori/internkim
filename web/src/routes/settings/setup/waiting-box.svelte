<script lang="ts">
	import { page } from '$app/state';
	import type { EmptyBox } from '$lib/company/box';
	import { companySlugOf } from '$lib/company-path';
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import { Spinner } from '$lib/components/ui/spinner';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { appReadsBoxCodes, readBoxCode } from '$lib/native-shell/box-code';
	import { tick } from 'svelte';
	import SettingsRow from '../settings-row.svelte';
	import { codePageAddress, handOverPlace, waitForCodeOf } from './box-code-hand-over';
	import { shortBoxName } from './box-step';
	import { readCodeUntilItAnswers } from './read-code-until';
	import RowLine from './row-line.svelte';
	import { hostSetupText } from './text';

	let {
		box,
		isConnecting,
		isBusy,
		isReadingACode = $bindable(),
		onCodeRead,
		onCodeTyped
	}: {
		box: EmptyBox;
		isConnecting: boolean;
		isBusy: boolean;
		isReadingACode: boolean;
		onCodeRead: (publicKey: string, code: string) => Promise<boolean>;
		onCodeTyped: (publicKey: string, code: string) => Promise<void>;
	} = $props();

	const text = createPageText(hostSetupText);
	const shortName = $derived(shortBoxName(box.publicKey));
	const place = handOverPlace();
	const companySlug = $derived(companySlugOf(page.url.pathname));
	const codePage = $derived(codePageAddress(box, place, companySlug));
	const wayToTheCode = $derived(whereTheCodeIs());
	let isReading = $state(false);
	let isAskingForCode = $state(false);
	let couldNotRead = $state(false);
	let typedCode = $state('');
	let codePageLink = $state<HTMLElement | null>(null);
	let codeField = $state<HTMLInputElement | null>(null);
	const isWorking = $derived(isReading || isConnecting);

	function whereTheCodeIs(): string {
		if (!codePage) return text.pairingCodeOnTheBox;
		return place === 'nowhere' ? text.pairingCodeToType : text.pairingCodeOnItsPage;
	}

	async function connect() {
		if (!appReadsBoxCodes()) {
			await askForCode();
			return;
		}
		isReading = true;
		isReadingACode = true;
		try {
			const code = await readCodeUntilItAnswers(() => readBoxCode(box));
			isAskingForCode = !(code && (await onCodeRead(box.publicKey, code)));
		} catch (error) {
			console.warn('the box could not be connected by its own code', error);
			isAskingForCode = true;
		} finally {
			couldNotRead = isAskingForCode;
			isReading = false;
			isReadingACode = false;
		}
		if (isAskingForCode) await askForCode();
	}

	async function askForCode() {
		isAskingForCode = true;
		await tick();
		(codePageLink ?? codeField)?.focus();
	}

	function waitForItsCode() {
		waitForCodeOf(box.publicKey, companySlug);
	}

	function sendTypedCode(event: SubmitEvent) {
		event.preventDefault();
		void onCodeTyped(box.publicKey, typedCode.trim());
	}
</script>

{#snippet connectButton()}
	<Button aria-label="{isWorking ? text.connecting : text.connect} {shortName}" onclick={() => void connect()} disabled={isBusy}>
		{#if isWorking}<Spinner />{text.connecting}{:else}{text.connect}{/if}
	</Button>
{/snippet}

{#snippet codeForm()}
	<form class="grid gap-3" onsubmit={sendTypedCode}>
		<RowLine role="status">
			{couldNotRead ? `${text.couldNotReadCode} ` : ''}{wayToTheCode}
		</RowLine>
		<div class="flex flex-wrap items-center gap-2">
			{#if codePage}
				<Button class="max-sm:h-10 max-sm:w-full" href={codePage} target="_blank" rel="noreferrer" onpointerdown={waitForItsCode} onclick={waitForItsCode} bind:ref={codePageLink}>
					{text.showCode}
				</Button>
			{/if}
			<div class="flex min-w-0 flex-[1_1_240px] items-center gap-2">
				<Input
					class="min-w-0 flex-1 font-mono uppercase"
					aria-label="{text.pairingCode} {shortName}"
					placeholder="ABCD-EFGH"
					autocomplete="off"
					maxlength={32}
					bind:ref={codeField}
					bind:value={typedCode}
				/>
				<Button type="submit" variant={codePage ? 'outline' : 'default'} aria-label="{isConnecting ? text.connecting : text.confirmConnect} {shortName}" disabled={isBusy}>
					{isConnecting ? text.connecting : text.confirmConnect}
				</Button>
			</div>
		</div>
	</form>
{/snippet}

<SettingsRow
	title={box.hostName ?? text.foundBox}
	control={isAskingForCode ? undefined : connectButton}
	below={isAskingForCode ? codeForm : undefined}
>
	{#snippet details()}
		<RowLine><code class="font-mono text-xs">{shortName}</code></RowLine>
	{/snippet}
</SettingsRow>
