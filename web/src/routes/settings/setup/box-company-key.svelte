<script lang="ts">
	import type { ConnectedBox } from '$lib/company/box';
	import type { CompanyKeySeal } from '$lib/company/company-key-seal';
	import { Badge } from '$lib/components/ui/badge';
	import { Button } from '$lib/components/ui/button';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { isPasskeySupported } from '$lib/passkey-prf';
	import { userFacingFailure } from '$lib/user-facing-failure';
	import { onMount } from 'svelte';
	import SettingsRow from '../settings-row.svelte';
	import { fetchCompanyKeySeals, keepCompanyKeyUnderPasskey, unsealCompanyKeyFor } from './box-company-key-client';
	import type { BoxList } from './box-list-state.svelte';
	import { shortBoxName } from './box-step';
	import RowLine from './row-line.svelte';
	import { hostSetupText } from './text';

	let { list }: { list: BoxList } = $props();

	const text = createPageText(hostSetupText);
	const refreshMilliseconds = 5000;
	let seals = $state<CompanyKeySeal[]>([]);
	let isPending = $state(true);
	let isWorking = $state(false);
	let errorMessage = $state('');
	const kept = $derived(seals.find((seal) => seal.sealed !== null) ?? null);
	const isAsked = $derived(seals.length > 0 && !kept);
	const isHeldByABox = $derived(list.boxes.boxes.some((box) => box.holdsCompanyKey));
	const awaiting = $derived(list.boxes.boxes.filter((box) => !box.holdsCompanyKey));
	const canKeep = $derived(!isPending && !isAsked && isHeldByABox);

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
		isPending = false;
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
			list.show(await unsealCompanyKeyFor(box, seal));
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

{#snippet keptBadge()}<Badge variant="secondary">{text.companyKeyKeeping}</Badge>{/snippet}
{#snippet keepButton()}
	<Button variant="outline" onclick={() => void keep()} disabled={isWorking}>{text.companyKeyKeep}</Button>
{/snippet}

{#if isPasskeySupported()}
	<SettingsRow title={text.companyKeyTitle} control={kept ? keptBadge : canKeep ? keepButton : undefined} {isPending}>
		{#snippet details()}
			{#if kept}
				<RowLine role="status">{text.companyKeyKept}</RowLine>
			{:else}
				<RowLine>{text.companyKeyDescription}</RowLine>
				{#if isAsked}<RowLine role="status">{text.companyKeyAsked}</RowLine>{/if}
			{/if}
			{#if errorMessage}<RowLine role="alert">{errorMessage}</RowLine>{/if}
		{/snippet}
	</SettingsRow>
	{#if kept}
		{#each awaiting as box (box.publicKey)}
			<SettingsRow
				title={text.companyKeyUnsealTitle.replace('{box}', box.hostName ?? shortBoxName(box.publicKey))}
				description={isHeldByABox ? text.companyKeyUnsealBesideAHolder : text.companyKeyUnsealDescription}
			>
				{#snippet control()}
					<Button aria-label={list.actionOn(box, text.companyKeyUnseal)} onclick={() => void unsealFor(box)} disabled={isWorking}>
						{text.companyKeyUnseal}
					</Button>
				{/snippet}
			</SettingsRow>
		{/each}
	{/if}
{/if}
