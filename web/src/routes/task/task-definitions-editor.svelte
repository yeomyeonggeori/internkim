<script lang="ts">
	import { toast } from 'svelte-sonner';
	import { saveTaskDefinitions } from './task-api';
	import TaskDefinitionsView from './task-definitions-view.svelte';
	import type { LoadTask } from './task-load-tracker';
	import type { TaskDefinitions, TaskSummary } from './task-types';
	import { unknownDefinitionColor } from './task-definition-colors';
	import { paletteColorAt } from '$lib/color-picker-palette';
	import { taskText } from './text';
	import { labelRenamedTo, noLabelRenames, type LabelRenames } from '$lib/task/task-vocabulary';
	import type { PageText } from '$lib/i18n/page-text.svelte';

	type TaskDefinitionsText = PageText<typeof taskText>['definitions'];
	type DefinitionSaveState = 'idle' | 'saving' | 'saved' | 'error';

	type Props = {
		summary: TaskSummary | null;
		isFresh: boolean;
		loadError: string;
		text: TaskDefinitionsText;
		loadTask: LoadTask;
	};

	let { summary, isFresh, loadError, text, loadTask }: Props = $props();

	let categoryDrafts = $state<string[]>([]);
	let typeDrafts = $state<string[]>([]);
	let categoryColorDrafts = $state<Record<string, string>>({});
	let typeColorDrafts = $state<Record<string, string>>({});
	let categoryDescriptionDrafts = $state<Record<string, string>>({});
	let typeDescriptionDrafts = $state<Record<string, string>>({});
	let renamesToSave = $state<LabelRenames>(noLabelRenames);
	let etcBusinessColorDraft = $state('');
	let etcTypeColorDraft = $state('');
	let newCategoryColor = $state('');
	let newTypeColor = $state('');
	let newCategoryText = $state('');
	let newTypeText = $state('');
	let definitionSaveState = $state<DefinitionSaveState>('idle');
	let definitionErrorMessage = $state('');

	const emptyDefinitions: TaskDefinitions = {
		categories: [],
		types: [],
		sizes: []
	};

	const definitions = () => summary?.definitions ?? emptyDefinitions;
	const currentWeek = () => summary?.week.code ?? '';
	const canEditDefinitions = () => isFresh && summary !== null && definitions().sizes.length > 0;

	$effect(() => {
		const currentDefinitions = definitions();
		categoryDrafts = [...currentDefinitions.categories];
		typeDrafts = [...currentDefinitions.types];
		categoryColorDrafts = { ...(currentDefinitions.categoryColors ?? {}) };
		typeColorDrafts = { ...(currentDefinitions.typeColors ?? {}) };
		categoryDescriptionDrafts = { ...(currentDefinitions.categoryDescriptions ?? {}) };
		typeDescriptionDrafts = { ...(currentDefinitions.typeDescriptions ?? {}) };
		etcBusinessColorDraft = currentDefinitions.etcBusinessColor ?? '';
		etcTypeColorDraft = currentDefinitions.etcTypeColor ?? '';
	});

	function addCategory(): void {
		const value = newCategoryText.trim();
		if (!value || categoryDrafts.includes(value)) return;
		categoryColorDrafts = { ...categoryColorDrafts, [value]: nextCategoryColor() };
		categoryDrafts = [...categoryDrafts, value];
		newCategoryText = '';
		newCategoryColor = '';
		void saveDefinitions();
	}

	function addType(): void {
		const value = newTypeText.trim();
		if (!value || typeDrafts.includes(value)) return;
		typeColorDrafts = { ...typeColorDrafts, [value]: nextTypeColor() };
		typeDrafts = [...typeDrafts, value];
		newTypeText = '';
		newTypeColor = '';
		void saveDefinitions();
	}

	function nextCategoryColor(): string {
		return newCategoryColor || paletteColorAt(categoryDrafts.length);
	}

	function nextTypeColor(): string {
		return newTypeColor || paletteColorAt(typeDrafts.length);
	}

	function setCategoryColor(index: number, color: string): void {
		const value = categoryDrafts[index];
		if (!value) return;
		categoryColorDrafts = { ...categoryColorDrafts, [value]: color };
		void saveDefinitions();
	}

	function setTypeColor(index: number, color: string): void {
		const value = typeDrafts[index];
		if (!value) return;
		typeColorDrafts = { ...typeColorDrafts, [value]: color };
		void saveDefinitions();
	}

	function setCategoryDescription(index: number, description: string): void {
		const value = categoryDrafts[index];
		if (!value) return;
		categoryDescriptionDrafts = { ...categoryDescriptionDrafts, [value]: description };
		void saveDefinitions();
	}

	function setTypeDescription(index: number, description: string): void {
		const value = typeDrafts[index];
		if (!value) return;
		typeDescriptionDrafts = { ...typeDescriptionDrafts, [value]: description };
		void saveDefinitions();
	}

	function setEtcBusinessColor(color: string): void {
		etcBusinessColorDraft = color;
		void saveDefinitions();
	}

	function setEtcTypeColor(color: string): void {
		etcTypeColorDraft = color;
		void saveDefinitions();
	}

	function updateCategory(index: number, value: string): void {
		const previous = categoryDrafts[index];
		if (previous === undefined) return;
		categoryDrafts = categoryDrafts.map((item, itemIndex) => (itemIndex === index ? value : item));
		categoryColorDrafts = entryRenamed(categoryColorDrafts, previous, value);
		categoryDescriptionDrafts = entryRenamed(categoryDescriptionDrafts, previous, value);
		renamesToSave = { ...renamesToSave, businesses: labelRenamedTo(renamesToSave.businesses, previous, value) };
	}

	function updateType(index: number, value: string): void {
		const previous = typeDrafts[index];
		if (previous === undefined) return;
		typeDrafts = typeDrafts.map((item, itemIndex) => (itemIndex === index ? value : item));
		typeColorDrafts = entryRenamed(typeColorDrafts, previous, value);
		typeDescriptionDrafts = entryRenamed(typeDescriptionDrafts, previous, value);
		renamesToSave = { ...renamesToSave, types: labelRenamedTo(renamesToSave.types, previous, value) };
	}

	function entryRenamed(entries: Record<string, string>, previous: string, next: string): Record<string, string> {
		if (!(previous in entries)) return entries;
		const { [previous]: kept, ...others } = entries;
		return { ...others, [next]: kept };
	}

	async function removeCategory(index: number): Promise<void> {
		categoryDrafts = categoryDrafts.filter((_item, itemIndex) => itemIndex !== index);
		await saveDefinitions();
	}

	async function removeType(index: number): Promise<void> {
		typeDrafts = typeDrafts.filter((_item, itemIndex) => itemIndex !== index);
		await saveDefinitions();
	}

	async function saveDefinitions(): Promise<void> {
		if (!summary?.isAdmin || !canEditDefinitions()) return;
		definitionSaveState = 'saving';
		definitionErrorMessage = '';
		try {
			await saveTaskDefinitions(
				{
					categories: categoryDrafts,
					categoryColors: entriesForValues(categoryDrafts, categoryColorDrafts),
					categoryDescriptions: entriesForValues(categoryDrafts, categoryDescriptionDrafts),
					types: typeDrafts,
					typeColors: entriesForValues(typeDrafts, typeColorDrafts),
					typeDescriptions: entriesForValues(typeDrafts, typeDescriptionDrafts),
					...(etcBusinessColorDraft ? { etcBusinessColor: etcBusinessColorDraft } : {}),
					...(etcTypeColorDraft ? { etcTypeColor: etcTypeColorDraft } : {})
				},
				text.saveError,
				text.definitionInUse,
				renamesToSave
			);
			renamesToSave = noLabelRenames;
			await loadTask(currentWeek());
			definitionSaveState = 'saved';
			toast.success(text.saved);
		} catch (error) {
			definitionErrorMessage = error instanceof Error ? error.message : text.saveError;
			definitionSaveState = 'error';
			toast.error(definitionErrorMessage);
		}
	}

	function entriesForValues(values: string[], colors: Record<string, string>): Record<string, string> {
		return Object.fromEntries(values.filter((value) => colors[value]).map((value) => [value, colors[value]]));
	}

</script>

<TaskDefinitionsView
	definitions={definitions()}
	{categoryDrafts}
	{categoryDescriptionDrafts}
	{setCategoryDescription}
	{setCategoryColor}
	setNewCategoryColor={(color) => (newCategoryColor = color)}
	setNewTypeColor={(color) => (newTypeColor = color)}
	{setTypeColor}
	{typeDrafts}
	{typeDescriptionDrafts}
	{setTypeDescription}
	etcBusinessColor={etcBusinessColorDraft || unknownDefinitionColor}
	etcTypeColor={etcTypeColorDraft || unknownDefinitionColor}
	{setEtcBusinessColor}
	{setEtcTypeColor}
	isAdmin={summary?.isAdmin ?? false}
	hasDefinitions={summary !== null && definitions().sizes.length > 0}
	canEditDefinitions={canEditDefinitions()}
	{definitionSaveState}
	{loadError}
	{text}
	{updateCategory}
	{updateType}
	{removeCategory}
	{removeType}
	{addCategory}
	{addType}
	setNewCategoryText={(value) => (newCategoryText = value)}
	setNewTypeText={(value) => (newTypeText = value)}
	{saveDefinitions}
/>
