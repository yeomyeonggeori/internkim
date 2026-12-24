<script lang="ts">
	import { maximumSSIDBytes, type NearbyNetwork } from '$lib/company/box';
	import { Button } from '$lib/components/ui/button';
	import * as Dialog from '$lib/components/ui/dialog';
	import * as Field from '$lib/components/ui/field';
	import { Input } from '$lib/components/ui/input';
	import * as Select from '$lib/components/ui/select';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { onMount } from 'svelte';
	import type { BoxWifiChangeState } from './box-wifi-change-state.svelte';
	import { hostSetupText } from './text';

	let { wifi, onClose }: { wifi: BoxWifiChangeState; onClose: () => void } = $props();

	const text = createPageText(hostSetupText);
	const fieldID = $props.id();
	const typedChoice = 'typed';

	let wantedChoice = $state('');
	let typedSSID = $state('');
	let password = $state('');
	let isSending = $state(false);
	let problem = $state('');

	const hasNetworks = $derived(wifi.networks.length > 0);
	const preferred = $derived(wifi.networks.find((network) => network.isConnected) ?? wifi.networks[0]);
	const choice = $derived(wantedChoice || (preferred && !typedSSID ? choiceOf(preferred) : typedChoice));
	const chosen = $derived(wifi.networks.find((network) => choiceOf(network) === choice));

	onMount(() => void wifi.refresh());

	function choiceOf(network: NearbyNetwork): string {
		return `network:${network.ssid}`;
	}

	function labelOf(network: NearbyNetwork): string {
		const marks = [network.isConnected ? text.wifiConnectedMark : '', network.isSecured ? text.wifiSecuredMark : ''];
		return [network.ssid, ...marks.filter((mark) => mark !== '')].join(' ');
	}

	function problemWith(ssid: string): string {
		if (!ssid) return text.wifiFieldsMissing;
		if (new TextEncoder().encode(ssid).length > maximumSSIDBytes) return text.wifiSSIDTooLong;
		return '';
	}

	async function send(event: SubmitEvent) {
		event.preventDefault();
		const ssid = chosen?.ssid ?? typedSSID.trim();
		problem = problemWith(ssid);
		if (problem) return;
		isSending = true;
		const isSent = await wifi.change(ssid, password);
		isSending = false;
		if (isSent) onClose();
	}
</script>

<form class="grid gap-4" onsubmit={send}>
	<Dialog.Header><Dialog.Title>{text.wifiChange}</Dialog.Title></Dialog.Header>
	<Field.Field>
		<Field.Label for="{hasNetworks ? 'nearby' : 'typed'}-{fieldID}">{text.wifiSSID}</Field.Label>
		{#if hasNetworks}
			<Select.Root type="single" value={choice} onValueChange={(wanted) => (wantedChoice = wanted)} disabled={isSending}>
				<Select.Trigger id="nearby-{fieldID}" class="w-full">{chosen?.ssid ?? text.wifiTypeManually}</Select.Trigger>
				<Select.Content>
					<Select.Group>
						<Select.GroupHeading>{text.wifiNearbyChoose}</Select.GroupHeading>
						{#each wifi.networks as network (network.ssid)}
							<Select.Item value={choiceOf(network)} label={network.ssid}>{labelOf(network)}</Select.Item>
						{/each}
						<Select.Item value={typedChoice} label={text.wifiTypeManually}>{text.wifiTypeManually}</Select.Item>
					</Select.Group>
				</Select.Content>
			</Select.Root>
		{/if}
		{#if !chosen}
			<Input
				id="typed-{fieldID}"
				aria-label={hasNetworks ? text.wifiTypeManually : undefined}
				bind:value={typedSSID}
				autocomplete="off"
				disabled={isSending}
			/>
		{/if}
		{#if !hasNetworks}<Field.Description>{text.wifiNoNearbyReported}</Field.Description>{/if}
	</Field.Field>
	<Field.Field>
		<Field.Label for="password-{fieldID}">{text.wifiPassword}</Field.Label>
		<Input id="password-{fieldID}" type="password" bind:value={password} autocomplete="off" disabled={isSending} />
	</Field.Field>
	{#if problem || wifi.loadError}<Field.Error>{problem || wifi.loadError}</Field.Error>{/if}
	<Dialog.Footer class="flex-row justify-end">
		<Button type="button" variant="outline" onclick={onClose} disabled={isSending}>{text.cancel}</Button>
		<Button type="submit" disabled={isSending}>{isSending ? text.wifiApplying : text.wifiApply}</Button>
	</Dialog.Footer>
</form>
