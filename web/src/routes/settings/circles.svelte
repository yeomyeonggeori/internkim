<script lang="ts">
	import PageNotice from '$lib/components/page-notice.svelte';
	import { Button } from '$lib/components/ui/button';
	import { circleName } from '$lib/data-room/model';
	import type { ListedCircle } from '$lib/data-room/schemas';
	import { dataRoomText } from '$lib/data-room/text';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import { onMount } from 'svelte';
	import CircleEditor from './circle-editor.svelte';
	import { circleSummary } from './circle-summary';
	import { CompanyCirclesState } from './company-circles-state.svelte';
	import { CompanyDataRoomState } from './company-data-room-state.svelte';
	import { CompanyPeopleState } from './company-people-state.svelte';
	import SettingsBlock from './settings-block.svelte';
	import SettingsNote from './settings-note.svelte';
	import SettingsRow from './settings-row.svelte';
	import { companySettingsText } from './text';

	const text = createPageText(dataRoomText);
	const circles = new CompanyCirclesState(text);
	const room = new CompanyDataRoomState(text);
	const people = new CompanyPeopleState(createPageText(companySettingsText));

	let opened = $state.raw<{ circle?: ListedCircle }>();
	let isEditorOpen = $state(false);

	const isPending = $derived(!circles.isSettled || !room.isSettled || !people.isSettled);
	const isListed = $derived(!isPending && Boolean(circles.listed?.length));

	function openEditor(circle?: ListedCircle): void {
		opened = { circle };
		isEditorOpen = true;
	}

	onMount(() => {
		void circles.load();
		void room.load();
		void people.load();
	});
</script>

{#if room.loadError && !circles.loadError}<PageNotice icon={TriangleAlertIcon} title={room.loadError} />{/if}

{#snippet add()}
	<Button variant="outline" disabled={!circles.listed || !room.categories} onclick={() => openEditor()}><PlusIcon />{text.createCircle}</Button>
{/snippet}

<SettingsBlock title={text.circles} description={text.circlesDescription} actions={room.mayManage ? add : undefined} isList={isListed}>
	{#if circles.loadError && !circles.listed}
		<SettingsNote>{circles.loadError}</SettingsNote>
	{:else if isPending}
		<SettingsRow title={text.circles} isPending />
	{:else}
		{#each circles.listed ?? [] as circle (circle.id)}
			{@const shownName = circleName(circle, currentLocale.value)}
			{#snippet edit()}
				<Button
					variant="outline"
					disabled={!circles.isFresh}
					aria-label={text.editNamedCircle.replace('{name}', shownName)}
					onclick={() => openEditor(circle)}
				>
					{text.edit}
				</Button>
			{/snippet}
			<SettingsRow
				title={shownName}
				description={circleSummary(circle, { members: people.members, categories: room.categories }, currentLocale.value, text)}
				control={room.categories && room.mayManage ? edit : undefined}
				isListItem
			/>
		{:else}
			<SettingsNote>{text.noCirclesYet}</SettingsNote>
		{/each}
	{/if}
</SettingsBlock>

{#if opened && room.categories}
	{#key opened}
		<CircleEditor circle={opened.circle} {circles} categories={room.categories} bind:isOpen={isEditorOpen} />
	{/key}
{/if}
