<script lang="ts">
	import { userFacingFailure } from '$lib/user-facing-failure';
	import PageNotice from '$lib/components/page-notice.svelte';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import { onMount } from 'svelte';
	import * as Card from '$lib/components/ui/card';
	import * as Table from '$lib/components/ui/table';
	import * as Dialog from '$lib/components/ui/dialog';
	import { Button } from '$lib/components/ui/button';
	import { Checkbox } from '$lib/components/ui/checkbox';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { Spinner } from '$lib/components/ui/spinner';
	import { invokeTool } from '$lib/public-api-call';
	import type { ListedCircle } from '$lib/data-room/schemas';
	import { circleName } from '$lib/data-room/model';
	import { dataRoomText } from '$lib/data-room/text';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import CircleEditor from './circle-editor.svelte';
	import { circlesRead, companyPeopleRead, dataRoomRead } from './settings-reads';

	type Employee = { id: string; name: string; email: string };
	const text = createPageText(dataRoomText);
	const room = $derived(dataRoomRead.value);
	const employees = $derived<Employee[] | undefined>(
		companyPeopleRead.value?.map((person) => ({ id: person.personID, name: person.name || person.email, email: person.email }))
	);
	const circles = $derived(circlesRead.value ?? []);
	const hasCircles = $derived(circlesRead.value !== undefined);
	let selectedEmployee = $state<Employee | null>(null);
	let selectedCircles = $state<string[]>([]);
	let areCirclesFresh = $state(false);
	let isSaving = $state(false);
	let loadError = $state('');
	let errorMessage = $state('');
	const fieldID = $props.id();

	function circleNameShown(circle: ListedCircle): string {
		return circleName(circle, currentLocale.value);
	}

	function circlesOf(employeeID: string): ListedCircle[] {
		return circles.filter((circle) => circle.memberIDs.includes(employeeID));
	}

	function circleNamesOf(employeeID: string): string {
		return circlesOf(employeeID).map(circleNameShown).join(', ') || text.noCircles;
	}

	async function readCircles() {
		await circlesRead.read();
		areCirclesFresh = true;
	}

	async function reloadCircles() {
		await circlesRead.refresh();
		areCirclesFresh = true;
	}

	async function load() {
		try {
			await Promise.all([companyPeopleRead.read(), readCircles(), dataRoomRead.read()]);
		} catch (error) {
			loadError = userFacingFailure('settings circles request failed', error, { failed: text.loadFailed });
		}
	}

	function edit(employee: Employee) {
		selectedEmployee = employee;
		selectedCircles = circlesOf(employee.id).map((circle) => circle.id);
		errorMessage = '';
	}

	function toggle(circleID: string, checked: boolean) {
		selectedCircles = checked
			? [...selectedCircles, circleID]
			: selectedCircles.filter((selected) => selected !== circleID);
	}

	async function save() {
		if (!selectedEmployee) return;
		isSaving = true;
		try {
			await invokeTool('circle_member_update', {
				memberID: selectedEmployee.id,
				circleIDs: selectedCircles
			});
			await reloadCircles();
			selectedEmployee = null;
		} catch (error) {
			errorMessage = userFacingFailure('settings circles request failed', error, { failed: text.loadFailed });
		} finally {
			isSaving = false;
		}
	}
	onMount(load);
</script>

<section class="grid gap-4">
	<header class="grid gap-1">
		<h2 class="text-xl font-semibold">{text.circles}</h2>
		<p class="text-sm text-muted-foreground">{text.circlesDescription}</p>
	</header>
	{#if loadError}<PageNotice icon={TriangleAlertIcon} title={loadError} />{/if}
	{#if (!employees || !hasCircles) && !loadError}<p role="status" aria-busy="true" aria-label={text.circles} class="sr-only"></p>{/if}
	<Card.Root>
		<Card.Content>
			<Table.Root>
				<Table.Header>
					<Table.Row>
						<Table.Head class="w-[45%]">{text.name}</Table.Head>
						<Table.Head class="w-[40%]">{text.circles}</Table.Head>
						<Table.Head><span class="sr-only">{text.chooseCircles}</span></Table.Head>
					</Table.Row>
				</Table.Header>
				<Table.Body>
					{#if !employees && !loadError}
						{#each [0, 1, 2] as row (row)}
							<Table.Row aria-hidden="true" class="hover:bg-transparent">
								<Table.Cell>
									<div class="flex h-5 items-center"><Skeleton class="h-3.5 w-16" /></div>
									<div class="flex h-4 items-center"><Skeleton class="h-3 w-36" /></div>
								</Table.Cell>
								<Table.Cell><Skeleton class="h-3.5 w-24" /></Table.Cell>
								<Table.Cell></Table.Cell>
							</Table.Row>
						{/each}
					{/if}
					{#each employees ?? [] as employee (employee.id)}
						<Table.Row>
							<Table.Cell>
								<p class="font-medium">{employee.name}</p>
								<p class="text-xs text-muted-foreground">{employee.email}</p>
							</Table.Cell>
							<Table.Cell>
								{#if hasCircles}{circleNamesOf(employee.id)}{:else if !loadError}<Skeleton aria-hidden="true" class="h-3.5 w-24" />{/if}
							</Table.Cell>
							<Table.Cell class="text-right">
								<Button variant="outline" size="sm" disabled={!areCirclesFresh} onclick={() => edit(employee)}>{text.chooseCircles}</Button>
							</Table.Cell>
						</Table.Row>
					{/each}
				</Table.Body>
			</Table.Root>
		</Card.Content>
	</Card.Root>
	{#if errorMessage}<p role="alert" class="text-sm text-destructive">{errorMessage}</p>{/if}
	{#if room?.canManage && hasCircles}
		<CircleEditor {circles} {areCirclesFresh} categories={room.categories} onSaved={reloadCircles} />
	{:else if (!room || !hasCircles) && !loadError}
		<div aria-hidden="true" class="flex h-8 items-center gap-5">
			{#each [0, 1, 2] as circle (circle)}<Skeleton class="h-3.5 w-16" />{/each}
		</div>
	{/if}
</section>

<Dialog.Root
	open={selectedEmployee !== null}
	onOpenChange={(open) => {
		if (!open && !isSaving) selectedEmployee = null;
	}}
>
	<Dialog.Content
		><Dialog.Header
			><Dialog.Title>{text.chooseCircles}</Dialog.Title><Dialog.Description
				>{selectedEmployee?.name}</Dialog.Description
			></Dialog.Header
		>
		<div class="grid gap-3">
			{#each circles as circle (circle.id)}<div class="flex items-start gap-3">
					<Checkbox
						id="{fieldID}-{circle.id}"
						checked={selectedCircles.includes(circle.id)}
						onCheckedChange={(checked) => toggle(circle.id, checked === true)}
						disabled={isSaving}
					/><label for="{fieldID}-{circle.id}" class="grid gap-1 text-sm"
						><span>{circleNameShown(circle)}</span><span class="text-xs text-muted-foreground"
							>{circle.readableCategories.join(', ')}</span
						></label
					>
				</div>{/each}
		</div>
		{#if errorMessage}<p role="alert" class="text-sm text-destructive">{errorMessage}</p>{/if}
		<Dialog.Footer
			><Button disabled={isSaving} onclick={save}
				>{#if isSaving}<Spinner />{/if}{text.save}</Button
			></Dialog.Footer
		>
	</Dialog.Content>
</Dialog.Root>
