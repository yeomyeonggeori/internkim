<script lang="ts">
	import { userFacingFailure } from '$lib/user-facing-failure';
	import { onMount } from 'svelte';
	import { Button } from '$lib/components/ui/button';
	import * as Item from '$lib/components/ui/item';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import type { CompanyBoxes, ConnectedBox } from '$lib/company/box';
	import type { CompanyKeySeal } from '$lib/company/company-key-seal';
	import { isPasskeySupported } from '$lib/passkey-prf';
	import { shortBoxName } from './box-step';
	import { fetchCompanyKeySeals, keepCompanyKeyUnderPasskey, unsealCompanyKeyFor } from './box-company-key-client';
	import { hostSetupText } from './text';

	let { boxes, onChanged }: { boxes: CompanyBoxes; onChanged: (boxes: CompanyBoxes) => void } = $props();

	const text = createPageText(hostSetupText);
	const refreshMilliseconds = 5000;
	let seals = $state<CompanyKeySeal[]>([]);
	let isWorking = $state(false);
	let errorMessage = $state('');
	const kept = $derived(seals.find((seal) => seal.sealed !== null) ?? null);
	const isAsked = $derived(seals.length > 0 && !kept);
	const isHeldByABox = $derived(boxes.boxes.some((box) => box.holdsCompanyKey));
	const awaiting = $derived(boxes.boxes.filter((box) => !box.holdsCompanyKey));

	onMount(() => {
		void refresh();
		const timer = setInterval(() => {
			if (isAsked) void refresh();
		}, refreshMilliseconds);
		return () => clearInterval(timer);
	});

	async function refresh() {
		await whileWorking(async () => {
			seals = await fetchCompanyKeySeals();
		});
	}

	async function keep() {
		await whileWorking(async () => {
			seals = await keepCompanyKeyUnderPasskey();
		});
	}

	async function unsealFor(box: ConnectedBox) {
		if (!kept) return;
		const seal = kept;
		await whileWorking(async () => {
			onChanged(await unsealCompanyKeyFor(box, seal));
		});
	}

	async function whileWorking(work: () => Promise<void>) {
		isWorking = true;
		errorMessage = '';
		try {
			await work();
		} catch (error) {
			errorMessage = userFacingFailure('settings setup box company key request failed', error, { failed: text.boxFailed });
		} finally {
			isWorking = false;
		}
	}
</script>

{#if isPasskeySupported()}
	<Item.Root variant="outline">
		<Item.Content>
			<Item.Title>{text.companyKeyTitle}</Item.Title>
			<Item.Description>{text.companyKeyDescription}</Item.Description>
			{#if kept}
				<Item.Description role="status">{text.companyKeyKept}</Item.Description>
			{:else if isAsked}
				<Item.Description role="status">{text.companyKeyAsked}</Item.Description>
			{/if}
			{#if errorMessage}<Item.Description class="text-destructive">{errorMessage}</Item.Description>{/if}
		</Item.Content>
		{#if !kept && !isAsked && isHeldByABox}
			<Item.Actions>
				<Button onclick={keep} disabled={isWorking}>{text.companyKeyKeep}</Button>
			</Item.Actions>
		{/if}
	</Item.Root>
	{#if kept}
		{#each awaiting as box (box.publicKey)}
			<Item.Root variant="outline">
				<Item.Content>
					<Item.Title>{text.companyKeyUnsealTitle.replace('{box}', box.hostName ?? shortBoxName(box.publicKey))}</Item.Title>
					<Item.Description>{isHeldByABox ? text.companyKeyUnsealBesideAHolder : text.companyKeyUnsealDescription}</Item.Description>
				</Item.Content>
				<Item.Actions>
					<Button onclick={() => unsealFor(box)} disabled={isWorking}>{text.companyKeyUnseal}</Button>
				</Item.Actions>
			</Item.Root>
		{/each}
	{/if}
{/if}
