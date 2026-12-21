<script lang="ts">
	import { userFacingFailure } from '$lib/user-facing-failure';
	import { Button } from '$lib/components/ui/button';
	import * as Field from '$lib/components/ui/field';
	import { Input } from '$lib/components/ui/input';
	import { Spinner } from '$lib/components/ui/spinner';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { keepSecret } from '$lib/secret/keep-secret';
	import { SecretBindingKind, SecretOwner, type SecretRequirement } from '$lib/secret/secret';
	import CheckIcon from '@lucide/svelte/icons/check';
	import ClockIcon from '@lucide/svelte/icons/clock';
	import KeyRoundIcon from '@lucide/svelte/icons/key-round';
	import XIcon from '@lucide/svelte/icons/x';
	import { handoffText } from './text';

	let {
		requirement,
		expiresText,
		isFinishing,
		onKept,
		onAbandon
	}: {
		requirement: SecretRequirement;
		expiresText: string;
		isFinishing: boolean;
		onKept: () => void;
		onAbandon: () => void;
	} = $props();

	const text = createPageText(handoffText);

	let values = $state<Record<string, string>>({});
	let errorMessage = $state('');
	let isKeeping = $state(false);

	const labels = $derived([...requirement.plainFields, ...requirement.secretFields]);
	const isBusy = $derived(isKeeping || isFinishing);
	const usedWhere = $derived(usedWhereText(requirement));
	const whoseItIs = $derived(requirement.owner === SecretOwner.Company ? text.secretOwnedByCompany : text.secretOwnedByRequester);

	function usedWhereText(asked: SecretRequirement): string {
		const { kind, target } = asked.binding;
		if (kind === SecretBindingKind.Origin) return text.secretUsedOnSite.replace('{target}', target);
		if (kind === SecretBindingKind.App) return text.secretUsedInApp.replace('{target}', target);
		return text.secretUsedOnServer.replace('{target}', target);
	}

	function isWithheld(label: string): boolean {
		return requirement.secretFields.includes(label);
	}

	async function keep(event: SubmitEvent): Promise<void> {
		event.preventDefault();
		if (labels.some((label) => !(values[label] ?? ''))) {
			errorMessage = text.secretFieldsRequired;
			return;
		}
		isKeeping = true;
		errorMessage = '';
		try {
			await keepSecret(requirement, values);
			values = {};
			onKept();
		} catch (failure) {
			errorMessage = userFacingFailure('handoff secret entry request failed', failure, { failed: text.secretKeepFailed });
		} finally {
			isKeeping = false;
		}
	}
</script>

<form class="flex w-full max-w-sm flex-col gap-6" onsubmit={keep}>
	<header class="flex flex-col gap-2">
		<h1 class="flex items-center gap-2 text-lg font-semibold"><KeyRoundIcon class="size-5 shrink-0" />{requirement.purpose}</h1>
		<p class="text-sm">{usedWhere} {whoseItIs}</p>
		<p class="text-sm text-muted-foreground">{text.secretDescription}</p>
		<p class="flex items-center gap-1 text-xs text-muted-foreground"><ClockIcon class="size-3" />{expiresText}</p>
	</header>
	<Field.Group>
		{#each labels as label, index (label)}
			<Field.Field data-invalid={errorMessage ? true : undefined}>
				<Field.Label for={`secret-field-${index}`}>{label}</Field.Label>
				<Input
					id={`secret-field-${index}`}
					type={isWithheld(label) ? 'password' : 'text'}
					autocomplete={isWithheld(label) ? 'current-password' : 'username'}
					bind:value={values[label]}
					disabled={isBusy}
					oninput={() => (errorMessage = '')}
				/>
			</Field.Field>
		{/each}
		{#if errorMessage}
			<Field.Error>{errorMessage}</Field.Error>
		{/if}
	</Field.Group>
	<div class="flex justify-end gap-2">
		<Button type="button" variant="outline" size="sm" disabled={isBusy} onclick={onAbandon}>
			<XIcon data-icon="inline-start" />
			{text.abandon}
		</Button>
		<Button type="submit" size="sm" disabled={isBusy}>
			{#if isKeeping}<Spinner data-icon="inline-start" />{:else}<CheckIcon data-icon="inline-start" />{/if}
			{text.secretKeep}
		</Button>
	</div>
</form>
