import {
	companyFieldIdentity,
	companyFieldRows,
	unlistedCategory,
	type CompanyFieldGroup,
	type CompanyFieldRow
} from '$lib/data-room/company-fields';
import { fieldNamesOf } from '$lib/data-room/schemas';
import { invokeTool } from '$lib/public-api-call';
import { userFacingFailure } from '$lib/user-facing-failure';
import { toast } from 'svelte-sonner';
import { SvelteSet } from 'svelte/reactivity';
import { circlesRead, dataRoomCompanyRead, dataRoomRead } from './settings-reads';

type CompanyFieldsText = { loadFailed: string; settings: { saveFailed: string } };

const failureContext = 'settings company fields request failed';

function rememberedRows(): CompanyFieldRow[] | undefined {
	if (!dataRoomRead.value || !dataRoomCompanyRead.value) return undefined;
	const placed = dataRoomRead.value.fields.map((field) => ({ ...field, names: fieldNamesOf(field) }));
	return companyFieldRows(placed, dataRoomCompanyRead.value);
}

function rememberTheChange(): void {
	dataRoomRead.refresh().catch((failure: unknown) => {
		console.warn('the data room could not be read again after a field changed', { failure });
	});
}

export class CompanyFieldsState {
	rows = $state(rememberedRows());
	loadError = $state('');

	readonly categories = $derived(dataRoomRead.value?.categories ?? []);
	readonly circles = $derived(circlesRead.value);

	private readonly canManage = $derived(dataRoomRead.value?.canManage ?? false);
	private readonly savingFields = new SvelteSet<string>();
	private readonly text: CompanyFieldsText;
	private hasChangedAField = false;

	constructor(text: CompanyFieldsText) {
		this.text = text;
	}

	rowsOf(group: CompanyFieldGroup): CompanyFieldRow[] {
		return (this.rows ?? []).filter((row) => row.group === group);
	}

	isLocked(row: CompanyFieldRow): boolean {
		return !this.canManage || this.savingFields.has(companyFieldIdentity(row));
	}

	async load(): Promise<void> {
		try {
			await Promise.all([this.loadRows(), circlesRead.read()]);
		} catch (failure) {
			this.loadError = userFacingFailure(failureContext, failure, { failed: this.text.loadFailed });
		}
	}

	async move(row: CompanyFieldRow, categoryCode: string): Promise<void> {
		const previous = row.categoryCode;
		if (categoryCode === '' || categoryCode === previous) return;
		row.categoryCode = categoryCode;
		const change = invokeTool('dataroom_field_update', {
			kind: row.kind,
			field: row.field,
			...(categoryCode === unlistedCategory ? {} : { categoryCode })
		});
		if (!(await this.isStored(row, change))) row.categoryCode = previous;
	}

	async publish(row: CompanyFieldRow, isPublic: boolean): Promise<void> {
		row.isPublic = isPublic;
		const change = invokeTool('dataroom_publication_update', { kind: row.kind, field: row.field, isPublic });
		if (!(await this.isStored(row, change))) row.isPublic = !isPublic;
	}

	private async loadRows(): Promise<void> {
		await Promise.all([dataRoomRead.read(), dataRoomCompanyRead.read()]);
		if (!this.hasChangedAField) this.rows = rememberedRows();
	}

	private async isStored(row: CompanyFieldRow, change: Promise<unknown>): Promise<boolean> {
		const identity = companyFieldIdentity(row);
		this.hasChangedAField = true;
		this.savingFields.add(identity);
		try {
			await change;
			rememberTheChange();
			return true;
		} catch (failure) {
			toast.error(userFacingFailure(failureContext, failure, { failed: this.text.settings.saveFailed }));
			return false;
		} finally {
			this.savingFields.delete(identity);
		}
	}
}
