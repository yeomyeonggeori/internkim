<script lang="ts">
	import * as AlertDialog from '$lib/components/ui/alert-dialog';
	import { Button } from '$lib/components/ui/button';
	import * as Dialog from '$lib/components/ui/dialog';
	import * as Field from '$lib/components/ui/field';
	import { Input } from '$lib/components/ui/input';
	import { Textarea } from '$lib/components/ui/textarea';
	import * as ToggleGroup from '$lib/components/ui/toggle-group';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import {
		ModelRuleAction,
		ModelRuleMatcher,
		modelRuleDescriptionMaximumLength,
		modelRuleNameMaximumLength
	} from '$lib/model-rules/model-rule';
	import { modelRulePatternMaximumLength } from '$lib/model-rules/model-rule-pattern';
	import type { ModelRulesState } from './model-rules-state.svelte';
	import { modelRulesText } from './model-rules-text';

	let { editing }: { editing: ModelRulesState } = $props();

	const text = createPageText(modelRulesText);
	const fieldID = $props.id();

	function closeUnlessOpen(isOpen: boolean): void {
		if (!isOpen) editing.stopEditing();
	}

	function keepWhatWasTyped(event: Event): void {
		if (editing.hasTyped) event.preventDefault();
	}

	function save(event: SubmitEvent): void {
		event.preventDefault();
		void editing.save();
	}
</script>

<Dialog.Root bind:open={() => editing.isEditing, closeUnlessOpen}>
	<Dialog.Content
		class="max-h-[85vh] overflow-auto sm:max-w-md"
		closeLabel={text.close}
		onEscapeKeydown={keepWhatWasTyped}
		onInteractOutside={keepWhatWasTyped}
	>
		{#if editing.draft}
			{@const draft = editing.draft}
			<form class="grid gap-4" onsubmit={save}>
				<Dialog.Header><Dialog.Title>{draft.ruleID ? text.editTitle : text.add}</Dialog.Title></Dialog.Header>
				<Field.Field data-invalid={editing.nameError !== ''}>
					<Field.Label for="name-{fieldID}">{text.name}</Field.Label>
					<Input
						id="name-{fieldID}"
						bind:value={draft.name}
						maxlength={modelRuleNameMaximumLength}
						placeholder={text.namePlaceholder}
						disabled={editing.isSaving}
						aria-invalid={editing.nameError !== ''}
					/>
					{#if editing.nameError}<Field.Error>{editing.nameError}</Field.Error>{/if}
				</Field.Field>
				<Field.Field>
					<Field.Label id="matcher-{fieldID}">{text.matcher}</Field.Label>
					<ToggleGroup.Root
						type="single"
						variant="outline"
						spacing={1.5}
						aria-labelledby="matcher-{fieldID}"
						bind:value={() => draft.matcher, (chosen) => editing.chooseMatcher(chosen)}
						disabled={editing.isSaving || draft.ruleID !== undefined}
					>
						{#each [ModelRuleMatcher.Regex, ModelRuleMatcher.Jev] as matcher (matcher)}
							<ToggleGroup.Item value={matcher} class="flex-1">{text.matchers[matcher]}</ToggleGroup.Item>
						{/each}
					</ToggleGroup.Root>
				</Field.Field>
				{#if draft.matcher === ModelRuleMatcher.Regex}
					<Field.Field data-invalid={editing.contentError !== ''}>
						<Field.Label for="pattern-{fieldID}">{text.pattern}</Field.Label>
						<Input
							id="pattern-{fieldID}"
							class="font-mono"
							bind:value={draft.pattern}
							maxlength={modelRulePatternMaximumLength}
							disabled={editing.isSaving}
							autocomplete="off"
							spellcheck={false}
							aria-invalid={editing.contentError !== ''}
						/>
						{#if editing.contentError}<Field.Error>{editing.contentError}</Field.Error>
						{:else}<Field.Description>{text.patternHelp}</Field.Description>{/if}
					</Field.Field>
				{:else}
					<Field.Field data-invalid={editing.contentError !== ''}>
						<Field.Label for="content-{fieldID}">{text.content}</Field.Label>
						<Textarea
							id="content-{fieldID}"
							class="min-h-15"
							bind:value={draft.description}
							maxlength={modelRuleDescriptionMaximumLength}
							disabled={editing.isSaving}
							aria-invalid={editing.contentError !== ''}
						/>
						{#if editing.contentError}<Field.Error>{editing.contentError}</Field.Error>{/if}
					</Field.Field>
					<Field.Field>
						<Field.Label id="action-{fieldID}">{text.action}</Field.Label>
						<ToggleGroup.Root
							type="single"
							variant="outline"
							spacing={1.5}
							aria-labelledby="action-{fieldID}"
							bind:value={() => draft.action, (chosen) => editing.chooseAction(chosen)}
							disabled={editing.isSaving}
						>
							{#each [ModelRuleAction.Block, ModelRuleAction.Log] as action (action)}
								<ToggleGroup.Item value={action} class="flex-1">{text.actions[action]}</ToggleGroup.Item>
							{/each}
						</ToggleGroup.Root>
					</Field.Field>
				{/if}
				{#if editing.saveError}<Field.Error>{editing.saveError}</Field.Error>{/if}
				<Dialog.Footer class="flex-row justify-end">
					{#if draft.ruleID}
						<Button
							type="button"
							variant="outline"
							class="mr-auto text-destructive hover:text-destructive"
							disabled={editing.isSaving}
							onclick={() => (editing.isConfirmingRemoval = true)}
						>
							{text.remove}
						</Button>
					{/if}
					<Button type="button" variant="outline" disabled={editing.isSaving} onclick={() => editing.stopEditing()}>{text.cancel}</Button>
					<Button type="submit" disabled={editing.isSaving}>{text.save}</Button>
				</Dialog.Footer>
			</form>
		{/if}
	</Dialog.Content>
</Dialog.Root>

<AlertDialog.Root bind:open={editing.isConfirmingRemoval}>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>{text.removeTitle}</AlertDialog.Title>
			<AlertDialog.Description>{text.removeDescription}</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel>{text.cancel}</AlertDialog.Cancel>
			<AlertDialog.Action variant="destructive" onclick={() => void editing.remove()}>{text.remove}</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
