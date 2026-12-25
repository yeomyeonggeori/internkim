<script lang="ts">
	import * as Field from '$lib/components/ui/field';
	import * as Select from '$lib/components/ui/select';
	import { Switch } from '$lib/components/ui/switch';
	import * as ToggleGroup from '$lib/components/ui/toggle-group';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { languageAutonym, replyLanguageOptions } from '$lib/persona/languages';
	import { speechRegisterName, speechRegisterOf, speechRegisters } from '$lib/persona/registers';
	import { toneTraits } from '$lib/persona/user-draft';
	import type { LearningSoulState } from './learning-soul-state.svelte';
	import { learningSoulText } from './learning-soul-text';
	import { soulTraitLimit } from './soul-draft';
	import { traitNameOf } from './soul-words';

	let { principles }: { principles: LearningSoulState } = $props();

	const text = createPageText(learningSoulText);
	const fieldID = $props.id();
</script>

{#if principles.draft}
	{@const draft = principles.draft}
	{@const register = speechRegisterOf(draft.register)}
	{@const selectableTraits = [...toneTraits, ...draft.traits.filter((trait) => !toneTraits.includes(trait))]}
	<Field.Field>
		<Field.Label for="register-{fieldID}">{text.register}</Field.Label>
		<Select.Root type="single" bind:value={draft.register} disabled={principles.isSaving}>
			<Select.Trigger id="register-{fieldID}" class="w-full">{speechRegisterName(draft.register, currentLocale.value)}</Select.Trigger>
			<Select.Content>
				<Select.Group>
					{#each speechRegisters as option (option.value)}
						<Select.Item value={option.value} label={speechRegisterName(option.value, currentLocale.value)} />
					{/each}
				</Select.Group>
			</Select.Content>
		</Select.Root>
		{#if register}
			<Field.Description class="grid gap-0.5"><span>{register.korean.example}</span><span>{register.english.example}</span></Field.Description>
		{/if}
	</Field.Field>
	<Field.Field>
		<Field.Label id="traits-{fieldID}">{text.traits}</Field.Label>
		<ToggleGroup.Root
			type="multiple"
			bind:value={draft.traits}
			variant="outline"
			size="sm"
			spacing={1.5}
			disabled={principles.isSaving}
			aria-labelledby="traits-{fieldID}"
			class="flex-wrap justify-start"
		>
			{#each selectableTraits as trait (trait)}
				<ToggleGroup.Item value={trait} disabled={principles.isSaving || (draft.traits.length >= soulTraitLimit && !draft.traits.includes(trait))}>
					{traitNameOf(trait)}
				</ToggleGroup.Item>
			{/each}
		</ToggleGroup.Root>
	</Field.Field>
	<Field.Field>
		<Field.Label for="language-{fieldID}">{text.languageDefault}</Field.Label>
		<Select.Root type="single" bind:value={draft.languageDefault} disabled={principles.isSaving}>
			<Select.Trigger id="language-{fieldID}" class="w-full">
				{draft.languageDefault ? languageAutonym(draft.languageDefault) : text.none}
			</Select.Trigger>
			<Select.Content>
				<Select.Group>
					{#each replyLanguageOptions(draft.languageDefault) as option (option.value)}
						<Select.Item value={option.value} label={option.label} />
					{/each}
				</Select.Group>
			</Select.Content>
		</Select.Root>
	</Field.Field>
	<Field.Field orientation="horizontal">
		<Switch id="match-requester-{fieldID}" bind:checked={draft.matchRequester} disabled={principles.isSaving} />
		<Field.Label for="match-requester-{fieldID}">{text.matchRequesterSwitch}</Field.Label>
	</Field.Field>
{/if}
