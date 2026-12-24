<script lang="ts">
	import { Button } from '$lib/components/ui/button';
	import * as Dialog from '$lib/components/ui/dialog';
	import * as Field from '$lib/components/ui/field';
	import { Input } from '$lib/components/ui/input';
	import { Textarea } from '$lib/components/ui/textarea';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import SettingsFold from '../settings/settings-fold.svelte';
	import { companySettingsText } from '../settings/text';
	import type { LearningSoulState } from './learning-soul-state.svelte';
	import { learningSoulText } from './learning-soul-text';
	import { lineFields } from './soul-document';
	import { lineFaultOf, type LineFault } from './soul-draft';
	import SoulSpeechFields from './soul-speech-fields.svelte';

	let { principles }: { principles: LearningSoulState } = $props();

	const text = createPageText(learningSoulText);
	const settingsText = createPageText(companySettingsText);
	const fieldID = $props.id();
	const reasonMaximumLength = 200;

	function wordsFor(fault: LineFault): string {
		const words = fault.kind === 'tooMany' ? text.tooManyLines : text.lineTooLong;
		return words.replace('{count}', String(fault.limit));
	}

	function closeUnlessOpen(isOpen: boolean): void {
		if (!isOpen) principles.stopEditing();
	}

	function keepWhatWasTyped(event: Event): void {
		if (principles.hasTyped) event.preventDefault();
	}

	function save(event: SubmitEvent): void {
		event.preventDefault();
		void principles.saveDraft();
	}
</script>

<Dialog.Root bind:open={() => principles.isEditing, closeUnlessOpen}>
	<Dialog.Content
		class="max-h-[85vh] overflow-auto sm:max-w-md"
		closeLabel={text.close}
		onEscapeKeydown={keepWhatWasTyped}
		onInteractOutside={keepWhatWasTyped}
	>
		{#if principles.draft}
			{@const draft = principles.draft}
			{@const hasFault = lineFields.some((field) => lineFaultOf(field, draft.lines[field]) !== undefined)}
			<form class="grid gap-4" onsubmit={save}>
				<Dialog.Header><Dialog.Title>{text.editTitle}</Dialog.Title></Dialog.Header>
				{#each lineFields as field, index (field)}
					{@const fault = lineFaultOf(field, draft.lines[field])}
					<Field.Field data-invalid={fault !== undefined}>
						<Field.Label for="{field}-{fieldID}">{text[field]}</Field.Label>
						<Textarea
							id="{field}-{fieldID}"
							bind:value={draft.lines[field]}
							disabled={principles.isSaving}
							aria-invalid={fault !== undefined}
							class={index === 0 ? 'min-h-20' : 'min-h-15'}
						/>
						{#if fault}<Field.Error>{wordsFor(fault)}</Field.Error>
						{:else if index === 0}<Field.Description>{settingsText.persona.linesPlaceholder}</Field.Description>{/if}
					</Field.Field>
				{/each}
				<div class="overflow-hidden rounded-lg border">
					<SettingsFold label={text.speech}><div class="grid gap-4 p-4"><SoulSpeechFields {principles} /></div></SettingsFold>
				</div>
				<Field.Field>
					<Field.Label for="reason-{fieldID}">{text.reason}</Field.Label>
					<Input
						id="reason-{fieldID}"
						bind:value={draft.reason}
						maxlength={reasonMaximumLength}
						placeholder={text.reasonPlaceholder}
						disabled={principles.isSaving}
					/>
				</Field.Field>
				{#if principles.saveError}<Field.Error>{principles.saveError}</Field.Error>{/if}
				<Dialog.Footer class="flex-row justify-end">
					<Button type="button" variant="outline" disabled={principles.isSaving} onclick={() => principles.stopEditing()}>{text.cancel}</Button>
					<Button type="submit" disabled={principles.isSaving || hasFault}>{text.save}</Button>
				</Dialog.Footer>
			</form>
		{/if}
	</Dialog.Content>
</Dialog.Root>
