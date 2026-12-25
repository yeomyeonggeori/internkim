<script lang="ts">
	import type { EmptyBox } from '$lib/company/box';
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import SettingsRow from '../settings-row.svelte';
	import { shortBoxName } from './box-step';
	import RowLine from './row-line.svelte';
	import { hostSetupText } from './text';

	let {
		box,
		isConnecting,
		isBusy,
		typedCode = $bindable(),
		onCodeTyped
	}: {
		box: EmptyBox;
		isConnecting: boolean;
		isBusy: boolean;
		typedCode: string;
		onCodeTyped: (publicKey: string, code: string) => Promise<void>;
	} = $props();

	const text = createPageText(hostSetupText);
	const shortName = $derived(shortBoxName(box.publicKey));
	const connectLabel = $derived(isConnecting ? text.connecting : text.connect);

	function whereTheCodeIs(): string {
		const [address] = box.pairingPageAddresses;
		return address ? text.pairingCodeAt.replace('{address}', address) : text.pairingCodeOnTheBox;
	}

	function sendTypedCode(event: SubmitEvent) {
		event.preventDefault();
		void onCodeTyped(box.publicKey, typedCode.trim());
	}
</script>

<SettingsRow title={box.hostName ?? text.foundBox} description={text.pairingCodeDescription} isField>
	{#snippet details()}
		<RowLine><code class="font-mono text-xs">{shortName}</code> · {whereTheCodeIs()}</RowLine>
	{/snippet}
	{#snippet control()}
		<form class="flex min-w-0 flex-1 items-center gap-2" onsubmit={sendTypedCode}>
			<Input
				class="min-w-0 flex-1 font-mono uppercase"
				aria-label="{text.pairingCode} {shortName}"
				placeholder="ABCD-EFGH"
				autocomplete="off"
				maxlength={32}
				bind:value={typedCode}
			/>
			<Button type="submit" aria-label="{connectLabel} {shortName}" disabled={isBusy}>{connectLabel}</Button>
		</form>
	{/snippet}
</SettingsRow>
