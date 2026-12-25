<script lang="ts">
	import DatePicker from '$lib/components/date-picker.svelte';
	import { Button } from '$lib/components/ui/button';
	import { confirmDelete } from '$lib/components/ui/confirm-delete-dialog';
	import * as Dialog from '$lib/components/ui/dialog';
	import * as Field from '$lib/components/ui/field';
	import { Input } from '$lib/components/ui/input';
	import { Spinner } from '$lib/components/ui/spinner';
	import type { AdminPageText } from './admin-types';
	import type { CompanyHolidaySettingsState } from './company-holiday-settings-state.svelte';
	import LabelledSwitch from './labelled-switch.svelte';

	type Props = {
		holidaySettings: CompanyHolidaySettingsState;
		text: AdminPageText['companyHolidays'];
	};

	let { holidaySettings, text }: Props = $props();

	const fieldID = $props.id();
	const isNameMissing = $derived(holidaySettings.validationAttempted && !holidaySettings.draft.title.trim());
	const isDateMissing = $derived(holidaySettings.validationAttempted && !holidaySettings.draft.date);

	function closeUnlessOpen(isOpen: boolean): void {
		if (!isOpen) holidaySettings.cancel();
	}

	function keepWhatWasTyped(event: Event): void {
		if (holidaySettings.hasChanges) event.preventDefault();
	}

	function save(event: SubmitEvent): void {
		event.preventDefault();
		void holidaySettings.save();
	}

	function askToRemove(): void {
		confirmDelete({
			title: text.removeConfirmationTitle,
			description: text.removeConfirmationDescription,
			confirm: { text: text.remove },
			cancel: { text: text.cancel },
			onConfirm: () => holidaySettings.remove()
		});
	}
</script>

<Dialog.Root bind:open={() => holidaySettings.isEditing, closeUnlessOpen}>
	<Dialog.Content
		class="sm:max-w-md"
		closeLabel={text.close}
		onEscapeKeydown={keepWhatWasTyped}
		onInteractOutside={keepWhatWasTyped}
	>
		<form class="grid gap-4" onsubmit={save}>
			<Dialog.Header>
				<Dialog.Title>{holidaySettings.draft.id ? text.editTitle : text.createTitle}</Dialog.Title>
			</Dialog.Header>
			<Field.Field data-invalid={isNameMissing}>
				<Field.Label for="{fieldID}-name">{text.name}</Field.Label>
				<Input
					id="{fieldID}-name"
					placeholder={text.namePlaceholder}
					bind:value={() => holidaySettings.draft.title, (title: string) => holidaySettings.updateDraft({ title })}
					disabled={holidaySettings.isSaving}
					aria-invalid={isNameMissing}
				/>
			</Field.Field>
			<Field.Field data-invalid={isDateMissing}>
				<Field.Label for="{fieldID}-date">{text.date}</Field.Label>
				<DatePicker
					id="{fieldID}-date"
					value={holidaySettings.draft.date}
					onValueChange={(date) => holidaySettings.updateDraft({ date })}
					disabled={holidaySettings.isSaving}
					aria-invalid={isDateMissing}
				/>
			</Field.Field>
			<LabelledSwitch
				label={text.recursAnnually}
				description={text.recurrenceDescription}
				isOn={holidaySettings.draft.recursAnnually}
				disabled={holidaySettings.isSaving}
				onChange={(recursAnnually) => holidaySettings.updateDraft({ recursAnnually })}
			/>
			{#if holidaySettings.saveError}<Field.Error>{holidaySettings.saveError}</Field.Error>{/if}
			<Dialog.Footer class="flex-row justify-end">
				{#if holidaySettings.draft.id}
					<Button
						type="button"
						variant="outline"
						class="mr-auto text-destructive hover:text-destructive"
						disabled={holidaySettings.isSaving}
						onclick={askToRemove}
					>
						{text.remove}
					</Button>
				{/if}
				<Button type="button" variant="outline" disabled={holidaySettings.isSaving} onclick={() => holidaySettings.cancel()}>
					{text.cancel}
				</Button>
				<Button type="submit" disabled={holidaySettings.isSaving}>
					{#if holidaySettings.isSaving}<Spinner data-icon="inline-start" />{/if}{text.save}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
