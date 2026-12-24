<script lang="ts">
	import { Button } from '$lib/components/ui/button';
	import * as Field from '$lib/components/ui/field';
	import { Input } from '$lib/components/ui/input';
	import * as Select from '$lib/components/ui/select';
	import { Spinner } from '$lib/components/ui/spinner';
	import { Textarea } from '$lib/components/ui/textarea';
	import * as ToggleGroup from '$lib/components/ui/toggle-group';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { replyLanguageOptions } from '$lib/persona/languages';
	import { speechRegisterName, speechRegisterOf, speechRegisters } from '$lib/persona/registers';
	import { toneTraitLimit, toneTraits } from '$lib/persona/user-draft';
	import type { MyAgentDocument } from './my-agent-document.svelte';
	import PendingControl from './pending-control.svelte';
	import SettingsBlock from './settings-block.svelte';
	import SettingsRow from './settings-row.svelte';
	import { companySettingsText } from './text';

	let { agentDocument }: { agentDocument: MyAgentDocument } = $props();

	const text = createPageText(companySettingsText);
	const traitLabels: Record<string, string> = text.persona.toneTraits;
	const fieldID = $props.id();

	const isPending = $derived(!agentDocument.hasLoaded);
	const isDisabled = $derived(!agentDocument.isFresh || agentDocument.isSaving);
	const selectableTraits = $derived([
		...toneTraits,
		...agentDocument.draft.traits.filter((trait) => !toneTraits.includes(trait))
	]);
	const isTraitLimitReached = $derived(agentDocument.draft.traits.length >= toneTraitLimit);
	const languageOptions = $derived(replyLanguageOptions(agentDocument.draft.languageDefault));
	const languageLabel = $derived(
		languageOptions.find((option) => option.value === agentDocument.draft.languageDefault)?.label ?? ''
	);
	const registerExample = $derived.by(() => {
		const register = speechRegisterOf(agentDocument.draft.register);
		if (!register || isPending) return '';
		return text.persona.registerExample.replace('{example}', register[currentLocale.value === 'en' ? 'english' : 'korean'].example);
	});

	function save(event: SubmitEvent) {
		event.preventDefault();
		void agentDocument.saveDraft();
	}
</script>

<form aria-label={text.persona.userTitle} onsubmit={save}>
	<SettingsBlock title={text.persona.userTitle} description={text.persona.userDescription}>
		<SettingsRow title={text.persona.callMeLabel} labelFor="{fieldID}-call-me" isField>
			{#snippet control()}
				<PendingControl {isPending} line="w-20" class="w-full">
					<Input id="{fieldID}-call-me" bind:value={agentDocument.draft.callMe} placeholder={text.persona.callMePlaceholder} disabled={isDisabled} />
				</PendingControl>
			{/snippet}
		</SettingsRow>
		<SettingsRow title={text.persona.userLanguageLabel} labelFor="{fieldID}-language" isField>
			{#snippet control()}
				<PendingControl {isPending} line="w-16" class="w-full">
					<Select.Root type="single" bind:value={agentDocument.draft.languageDefault} disabled={isDisabled}>
						<Select.Trigger id="{fieldID}-language" class="w-full">{isPending ? '' : languageLabel}</Select.Trigger>
						<Select.Content>
							<Select.Group>
								{#each languageOptions as option (option.value)}
									<Select.Item value={option.value} label={option.label} />
								{/each}
							</Select.Group>
						</Select.Content>
					</Select.Root>
				</PendingControl>
			{/snippet}
		</SettingsRow>
		<SettingsRow title={text.persona.toneRegisterLabel} labelFor="{fieldID}-register" description={registerExample} isField>
			{#snippet control()}
				<PendingControl {isPending} line="w-16" class="w-full">
					<Select.Root type="single" bind:value={agentDocument.draft.register} disabled={isDisabled}>
						<Select.Trigger id="{fieldID}-register" class="w-full">
							{isPending ? '' : speechRegisterName(agentDocument.draft.register, currentLocale.value)}
						</Select.Trigger>
						<Select.Content>
							<Select.Group>
								{#each speechRegisters as register (register.value)}
									<Select.Item value={register.value} label={speechRegisterName(register.value, currentLocale.value)} />
								{/each}
							</Select.Group>
						</Select.Content>
					</Select.Root>
				</PendingControl>
			{/snippet}
		</SettingsRow>
		<SettingsRow title={text.persona.traitsLabel}>
			{#snippet below()}
				<ToggleGroup.Root
					type="multiple"
					bind:value={agentDocument.draft.traits}
					variant="outline"
					spacing={2}
					disabled={isDisabled}
					aria-label={text.persona.traitsLabel}
					class="flex-wrap justify-start"
				>
					{#each selectableTraits as trait (trait)}
						<ToggleGroup.Item value={trait} disabled={isDisabled || (isTraitLimitReached && !agentDocument.draft.traits.includes(trait))}>
							{traitLabels[trait] || trait}
						</ToggleGroup.Item>
					{/each}
				</ToggleGroup.Root>
			{/snippet}
		</SettingsRow>
		<SettingsRow title={text.persona.aboutLabel} labelFor="{fieldID}-about" description={text.persona.aboutPlaceholder}>
			{#snippet below()}
				<PendingControl {isPending} line="top-3 w-3/5 translate-y-0">
					<Textarea id="{fieldID}-about" bind:value={agentDocument.draft.about} disabled={isDisabled} class="min-h-20" />
				</PendingControl>
			{/snippet}
		</SettingsRow>
		<SettingsRow title={text.persona.preferencesLabel} labelFor="{fieldID}-preferences" description={text.persona.linesPlaceholder}>
			{#snippet below()}
				<PendingControl {isPending} line="top-3 w-2/5 translate-y-0">
					<Textarea id="{fieldID}-preferences" bind:value={agentDocument.draft.preferencesText} disabled={isDisabled} class="min-h-20" />
				</PendingControl>
			{/snippet}
		</SettingsRow>
		{#snippet footer()}
			{#if agentDocument.saveError}<Field.Error class="mr-auto">{agentDocument.saveError}</Field.Error>{/if}
			<Button type="submit" disabled={isDisabled}>
				{#if agentDocument.isSaving}<Spinner data-icon="inline-start" />{/if}
				{text.persona.save}
			</Button>
		{/snippet}
	</SettingsBlock>
</form>
