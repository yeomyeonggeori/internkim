<script lang="ts">
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { userFacingFailure } from '$lib/user-facing-failure';
	import SettingsRow from '../settings-row.svelte';
	import type { BoxList } from './box-list-state.svelte';
	import { giveModelKey } from './host-setup-client';
	import RowLine from './row-line.svelte';
	import { hostSetupText } from './text';

	let { list, onSent }: { list: BoxList; onSent: () => void } = $props();

	const text = createPageText(hostSetupText);
	const modelKeyFieldID = $props.id();
	let modelKey = $state('');
	let isSending = $state(false);
	let errorMessage = $state('');

	async function sendModelKey(event: SubmitEvent) {
		event.preventDefault();
		const [anyBox] = list.boxes.boxes;
		if (!anyBox || !list.boxes.sealingKey) return;
		if (!modelKey.trim()) {
			errorMessage = text.modelKeyMissing;
			return;
		}
		isSending = true;
		errorMessage = '';
		try {
			list.show(await giveModelKey(anyBox.companyID, list.boxes.sealingKey, modelKey));
			modelKey = '';
			onSent();
		} catch (error) {
			errorMessage = userFacingFailure('settings setup box connection request failed', error, { failed: text.boxFailed });
		} finally {
			isSending = false;
		}
	}
</script>

<form onsubmit={sendModelKey}>
	<SettingsRow title={text.modelKey} labelFor={modelKeyFieldID} isField>
		{#snippet details()}
			<RowLine>
				{text.modelKeyDescription}
				<a href="https://openrouter.ai/keys" target="_blank" rel="noreferrer">{text.modelKeyLink}</a>
			</RowLine>
			{#if errorMessage}<RowLine role="alert">{errorMessage}</RowLine>{/if}
		{/snippet}
		{#snippet control()}
			<Input id={modelKeyFieldID} class="min-w-0 flex-1" bind:value={modelKey} type="password" autocomplete="off" />
			<Button type="submit" disabled={isSending}>{isSending ? text.sendingModelKey : text.sendModelKey}</Button>
		{/snippet}
	</SettingsRow>
</form>
