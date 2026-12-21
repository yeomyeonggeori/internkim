<script lang="ts">
	import { userFacingFailure } from '$lib/user-facing-failure';
	import PageNotice from '$lib/components/page-notice.svelte';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import { onMount } from 'svelte';
	import * as Card from '$lib/components/ui/card';
	import * as Select from '$lib/components/ui/select';
	import * as Table from '$lib/components/ui/table';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { Switch } from '$lib/components/ui/switch';
	import { invokeTool } from '$lib/public-api-call';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import { categoryName, circleName } from '$lib/data-room/model';
	import { fieldNamesOf } from '$lib/data-room/schemas';
	import { dataRoomCompanyText } from '$lib/data-room/company-text';
	import { companyFieldName } from '$lib/data-room/company-field-name';
	import {
		circlesReading,
		companyFieldIdentity,
		companyFieldRows,
		unlistedCategory,
		type CompanyFieldGroup,
		type CompanyFieldRow
	} from '$lib/data-room/company-fields';
	import { circlesRead, dataRoomCompanyRead, dataRoomRead } from './settings-reads';

	const groups: CompanyFieldGroup[] = ['profile', 'metric', 'record', 'empty'];
	const text = $derived(dataRoomCompanyText[currentLocale.value]);
	const room = $derived(dataRoomRead.value);
	const circles = $derived(circlesRead.value);
	let rows = $state<CompanyFieldRow[] | undefined>(rememberedRows());
	let hasChangedAField = false;
	const canManage = $derived(room?.canManage ?? false);
	let savingField = $state('');
	let loadError = $state('');
	let errorMessage = $state('');
	const categories = $derived((room?.categories ?? []).filter((category) => category.code !== unlistedCategory));

	function rememberedRows(): CompanyFieldRow[] | undefined {
		if (!dataRoomRead.value || !dataRoomCompanyRead.value) return undefined;
		const placed = dataRoomRead.value.fields.map((field) => ({ ...field, names: fieldNamesOf(field) }));
		return companyFieldRows(placed, dataRoomCompanyRead.value);
	}

	async function load() {
		try {
			await Promise.all([loadRows(), circlesRead.read()]);
		} catch (error) {
			loadError = userFacingFailure('settings company fields request failed', error, { failed: text.loadFailed });
		}
	}

	async function loadRows() {
		await Promise.all([dataRoomRead.read(), dataRoomCompanyRead.read()]);
		if (!hasChangedAField) rows = rememberedRows();
	}

	function rememberTheChange() {
		dataRoomRead.refresh().catch((failure: unknown) => {
			console.warn('the data room could not be read again after a field changed', { failure });
		});
	}

	async function move(row: CompanyFieldRow, categoryCode: string) {
		const previous = row.categoryCode;
		row.categoryCode = categoryCode;
		hasChangedAField = true;
		savingField = companyFieldIdentity(row);
		errorMessage = '';
		try {
			await invokeTool('dataroom_field_update', {
				kind: row.kind,
				field: row.field,
				...(categoryCode === unlistedCategory ? {} : { categoryCode })
			});
			rememberTheChange();
		} catch (error) {
			row.categoryCode = previous;
			errorMessage = userFacingFailure('settings company fields request failed', error, { failed: text.loadFailed });
		} finally {
			savingField = '';
		}
	}

	async function publish(row: CompanyFieldRow, isPublic: boolean) {
		row.isPublic = isPublic;
		hasChangedAField = true;
		savingField = companyFieldIdentity(row);
		errorMessage = '';
		try {
			await invokeTool('dataroom_publication_update', { kind: row.kind, field: row.field, isPublic });
			rememberTheChange();
		} catch (error) {
			row.isPublic = !isPublic;
			errorMessage = userFacingFailure('settings company fields request failed', error, { failed: text.loadFailed });
		} finally {
			savingField = '';
		}
	}

	function fieldLabel(row: CompanyFieldRow): string {
		return companyFieldName(row.kind, row.field, row.names, text, currentLocale.value);
	}

	function categoryLabel(code: string): string {
		if (code === unlistedCategory) return text.settings.unlisted;
		const category = categories.find((candidate) => candidate.code === code);
		return category ? `${category.code} · ${categoryName(category, currentLocale.value)}` : code;
	}

	function readers(code: string): string {
		const names = circlesReading(code, circles ?? [], room?.categories ?? [])
			.map((circle) => circleName(circle, currentLocale.value));
		return names.join(', ') || text.settings.nobody;
	}

	onMount(load);
</script>

{#snippet readersOf(row: CompanyFieldRow)}
	{#if circles}{readers(row.categoryCode)}{:else if !loadError}<Skeleton aria-hidden="true" class="h-3.5 w-32 max-w-full" />{/if}
{/snippet}

{#snippet categorySelect(row: CompanyFieldRow)}
	<Select.Root
		type="single"
		value={row.categoryCode}
		onValueChange={(value) => move(row, value)}
		disabled={savingField === companyFieldIdentity(row) || !canManage}
	>
		<Select.Trigger class="w-full md:w-64" aria-label={fieldLabel(row)}>
			<span class="truncate">{categoryLabel(row.categoryCode)}</span>
		</Select.Trigger>
		<Select.Content class="max-h-80">
			<Select.Item value={unlistedCategory} label={text.settings.unlisted}>{text.settings.unlisted}</Select.Item>
			<Select.Separator />
			{#each categories as category (category.code)}
				<Select.Item value={category.code} label={categoryLabel(category.code)} class={category.parent ? 'pl-6' : 'font-medium'}>
					{categoryLabel(category.code)}
				</Select.Item>
			{/each}
		</Select.Content>
	</Select.Root>
{/snippet}

{#if loadError}<PageNotice icon={TriangleAlertIcon} title={loadError} />{/if}

<Card.Root>
	<Card.Header>
		<Card.Title>{text.settings.title}</Card.Title>
		<Card.Description>{text.settings.description}</Card.Description>
	</Card.Header>
	<Card.Content class="grid gap-3">
		{#if !rows && !loadError}<p role="status" aria-busy="true" aria-label={text.settings.title} class="sr-only"></p>{/if}
		{#if rows || !loadError}
			<Table.Root class="table-fixed">
				<Table.Header>
					<Table.Row>
						<Table.Head class="md:w-48">{text.settings.field}</Table.Head>
						<Table.Head class="w-68 max-md:hidden">{text.settings.category}</Table.Head>
						<Table.Head class="max-md:hidden">{text.settings.readers}</Table.Head>
						<Table.Head class="w-24 text-right">{text.settings.publicPage}</Table.Head>
					</Table.Row>
				</Table.Header>
				<Table.Body>
					{#if !rows}
						{#each [0, 1, 2] as row (row)}
							<Table.Row aria-hidden="true" class="hover:bg-transparent">
								<Table.Cell>
									<div class="flex h-5 items-center"><Skeleton class="h-3.5 w-20" /></div>
									<div class="flex h-4 items-center"><Skeleton class="h-3 w-28" /></div>
								</Table.Cell>
								<Table.Cell class="max-md:hidden"><Skeleton class="h-3.5 w-32" /></Table.Cell>
								<Table.Cell class="max-md:hidden"><Skeleton class="h-3.5 w-32 max-w-full" /></Table.Cell>
								<Table.Cell></Table.Cell>
							</Table.Row>
						{/each}
					{/if}
					{#each groups as group (group)}
						{@const groupRows = (rows ?? []).filter((row) => row.group === group)}
						{#if groupRows.length > 0}
							<Table.Row class="hover:bg-transparent">
								<Table.Cell colspan={4} class="text-muted-foreground pt-5 pb-1 text-xs font-medium">{text.settings.kinds[group]}</Table.Cell>
							</Table.Row>
							{#each groupRows as row (companyFieldIdentity(row))}
								<Table.Row>
									<Table.Cell>
										<p class="truncate font-medium">{fieldLabel(row)}</p>
										<p class="text-muted-foreground truncate font-mono text-xs">{row.field}</p>
										<div class="mt-2 grid gap-1 md:hidden">
											{@render categorySelect(row)}
											<div class="text-muted-foreground truncate text-xs">{@render readersOf(row)}</div>
										</div>
									</Table.Cell>
									<Table.Cell class="max-md:hidden">{@render categorySelect(row)}</Table.Cell>
									<Table.Cell class="text-muted-foreground text-sm whitespace-normal max-md:hidden">{@render readersOf(row)}</Table.Cell>
									<Table.Cell class="text-right">
										<Switch aria-label="{text.settings.publicPage} · {fieldLabel(row)}"
											checked={row.isPublic}
											disabled={savingField === companyFieldIdentity(row) || !canManage}
											onCheckedChange={(checked) => publish(row, checked)} />
									</Table.Cell>
								</Table.Row>
							{/each}
						{/if}
					{/each}
				</Table.Body>
			</Table.Root>
		{/if}
		{#if errorMessage}<p role="alert" class="text-destructive text-sm">{errorMessage}</p>{/if}
	</Card.Content>
</Card.Root>
