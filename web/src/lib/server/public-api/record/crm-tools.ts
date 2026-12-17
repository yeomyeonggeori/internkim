import { WriteNotReadBack } from './tasks';
import type { SupabaseClient } from '@supabase/supabase-js';
import { crmStageSettles, isCRMStage, type CRMStage } from '$lib/crm/crm-stage';
import { convertedAmount } from '$lib/server/converted-amount';
import type { ExchangeRateProvider } from '$lib/server/exchange-rates';
import { roundedMoney, type Money } from '$lib/money';
import {
	activityCountForOpportunity,
	activityCountOfRow,
	answeredVocabulary,
	contactFromHint,
	contactsOfCompany,
	crmCompanyRow,
	contactColumns,
	opportunityByID,
	opportunityColumns,
	opportunityFromHint,
	opportunitiesWithActivityCounts,
	organizationColumns,
	organizationFromHint,
	organizationsOfCompany,
	vocabularyOfCompany,
	type ContactRow,
	type CRMCompanyRow,
	type CRMPipelineDefinition,
	type CRMVocabulary,
	type OpportunityRow,
	type OrganizationRow
} from './crm';
import { instantWritten } from './days';
import { fundingRecordOfHint } from './company-ledger-tools';
import { LabelUnresolved } from './labels';
import { personOfHint } from './people';
import type { RecordContext } from './company';
import type {
	CRMArchivedResult,
	CRMContactListInput,
	CRMContactListResult,
	CRMContactResult,
	CRMOpportunityListInput,
	CRMOpportunityListResult,
	CRMOpportunityMoveInput,
	CRMOpportunityResult,
	CRMOrganizationListInput,
	CRMOrganizationListResult,
	CRMOrganizationResult,
	CRMVocabularyResult,
	CRMVocabularySetInput
} from '../catalog/crm';
import { Refusal, InputRefused, AccessRefused, RecordAlreadyHolds, refusalOfPostgresError, type PostgresError } from '../refusal';

export type CRMColumnsWritten = {
	organizationHint?: string;
	opportunityHint?: string;
	contactHint?: string;
};

export type CRMLinks = {
	organization_id: string | null;
	opportunity_id: string | null;
	contact_id: string | null;
};

export type CRMColumnHolder = {
	organization_id: string | null;
	opportunity_id: string | null;
	contact_id: string | null;
};

export type CRMOrganizationWritten = {
	name?: string;
	types?: string[];
	status?: string;
	importance?: string;
	tags?: string[];
	ownerPersonHint?: string;
	address?: string;
	description?: string;
};

export type CRMContactWritten = {
	name?: string;
	organizationHint?: string;
	email?: string;
	phoneNumber?: string;
	role?: string;
	department?: string;
	description?: string;
};

export type CRMOpportunityWritten = {
	title?: string;
	organizationHint?: string;
	pipeline?: string;
	business?: string;
	amount?: Money;
	contactHint?: string;
	ownerPersonHint?: string;
	importance?: string;
	expectedCloseDate?: string;
	description?: string;
	fundingRoundHint?: string;
	stage?: string;
};

function searchableText(value: string): string {
	return value.trim().toLowerCase().split(/\s+/).join('');
}

function matchesQuery(searched: (string | null)[], query: string | undefined): boolean {
	const asked = searchableText(query ?? '');
	if (!asked) return true;
	return searched.some((value) => searchableText(value ?? '').includes(asked));
}

function hintOf(offered: string | undefined, subject: string): string {
	const hint = offered?.trim();
	if (!hint) throw new InputRefused(`this call names the ${subject} it is about`);
	return hint;
}

function auditOf(row: {
	created_at: string;
	created_by: string | null;
	updated_at: string;
	updated_by: string | null;
	archived_at: string | null;
	archived_by: string | null;
}) {
	return {
		createdAt: row.created_at,
		createdByPersonID: row.created_by ?? '',
		updatedAt: row.updated_at,
		updatedByPersonID: row.updated_by ?? '',
		archivedAt: row.archived_at,
		archivedByPersonID: row.archived_by ?? ''
	};
}

function answeredOrganization(row: OrganizationRow): CRMOrganizationResult {
	return {
		organizationID: row.id,
		name: row.name,
		status: row.status,
		types: row.types ?? [],
		tags: row.tags ?? [],
		importance: row.importance,
		ownerPersonID: row.owner_id ?? '',
		address: row.address ?? '',
		description: row.description ?? '',
		audit: auditOf(row)
	};
}

function answeredContact(row: ContactRow): CRMContactResult {
	return {
		contactID: row.id,
		organizationID: row.organization_id ?? '',
		name: row.name,
		email: row.email ?? '',
		phoneNumber: row.phone ?? '',
		role: row.title ?? '',
		department: row.department ?? '',
		description: row.description ?? '',
		audit: auditOf(row)
	};
}

function answeredOpportunity(row: OpportunityRow, activityCount: number): CRMOpportunityResult {
	return {
		opportunityID: row.id,
		organizationID: row.organization_id,
		contactID: row.contact_id ?? '',
		fundingRecordID: row.funding_record_id ?? '',
		title: row.name,
		business: row.business ?? '',
		pipeline: row.pipeline_id,
		stage: row.stage_id,
		stagePosition: row.stage_position,
		stageChangedAt: row.stage_changed_at,
		ownerPersonID: row.owner_id ?? '',
		amount: row.amount,
		settledAmount: row.base_amount,
		importance: row.importance,
		expectedCloseAt: row.due_at ?? '',
		expectedCloseTimeZone: row.due_time_zone ?? '',
		lostReason: row.lost_reason ?? '',
		description: row.description ?? '',
		activityCount,
		audit: auditOf(row)
	};
}

function archivedResult(id: string, name: string, archivedAt: string | null): CRMArchivedResult {
	return { recordID: id, name, archivedAt: archivedAt ?? '' };
}

async function writtenRow<Row>(
	caller: SupabaseClient,
	table: string,
	columns: string,
	change: Record<string, unknown>,
	id: string | null
): Promise<Row> {
	const written = id
		? caller.from(table).update(change).eq('id', id)
		: caller.from(table).insert(change);
	const { data, error } = await written.select(columns).returns<Row[]>();
	if (error) throw refusalOfPostgresError(error);
	const rows = data ?? [];
	if (rows.length === 1) return rows[0];
	throw new AccessRefused(`only somebody who works here can change this company's ${table} records`);
}

async function crmCompanyOf(context: RecordContext): Promise<CRMCompanyRow> {
	return context.company ?? crmCompanyRow(context.caller);
}

export async function organizationOfCRMHint(
	context: RecordContext,
	hint: string
): Promise<OrganizationRow> {
	return organizationFromHint(context.caller, hint);
}

export async function contactOfCRMHint(context: RecordContext, hint: string): Promise<ContactRow> {
	return contactFromHint(context.caller, hint);
}

export async function opportunityOfCRMHint(
	context: RecordContext,
	hint: string
): Promise<OpportunityRow> {
	return opportunityFromHint(context.caller, hint);
}

function ownerOf(context: RecordContext, hint: string | undefined, held: string | null): string | null {
	if (hint === undefined) return held;
	if (!hint.trim()) return null;
	return personOfHint(context.people, hint).personID;
}

function trimmedOr(written: string | undefined, held: string | null): string | null {
	if (written === undefined) return held;
	return written.trim() || null;
}

function organizationChange(
	context: RecordContext,
	input: CRMOrganizationWritten,
	row: OrganizationRow | null
): Record<string, unknown> {
	const change: Record<string, unknown> = {};
	if (input.name !== undefined) change.name = input.name.trim();
	if (input.status !== undefined) change.status = input.status.trim();
	if (input.importance !== undefined) change.importance = input.importance.trim();
	if (input.types !== undefined) change.types = input.types.map((type) => type.trim()).filter(Boolean);
	if (input.tags !== undefined) change.tags = input.tags.map((tag) => tag.trim()).filter(Boolean);
	if (input.address !== undefined) change.address = trimmedOr(input.address, null);
	if (input.description !== undefined) change.description = trimmedOr(input.description, null);
	if (input.ownerPersonHint !== undefined) {
		change.owner_id = ownerOf(context, input.ownerPersonHint, row?.owner_id ?? null);
	}
	return change;
}

export async function crmOrganizationList(
	context: RecordContext,
	input: CRMOrganizationListInput
): Promise<CRMOrganizationListResult> {
	const rows = (await organizationsOfCompany(context.caller, input.includeArchived === true)).filter(
		(row) => matchesQuery([row.name, row.address, row.description], input.query)
	);
	return { count: rows.length, organizations: rows.map(answeredOrganization) };
}

export async function crmOrganizationAdd(
	context: RecordContext,
	input: CRMOrganizationWritten
): Promise<CRMOrganizationResult> {
	if (!input.name?.trim()) throw new InputRefused('an organization needs a name');
	const written = await writtenRow<OrganizationRow>(
		context.caller,
		'organization',
		organizationColumns,
		{ company_id: context.companyID, ...organizationChange(context, input, null) },
		null
	);
	return answeredOrganization(written);
}

export async function crmOrganizationUpdate(
	context: RecordContext,
	input: CRMOrganizationWritten & { organizationHint?: string }
): Promise<CRMOrganizationResult> {
	const row = await organizationOfCRMHint(context, hintOf(input.organizationHint, 'organization'));
	const change = organizationChange(context, input, row);
	if (Object.keys(change).length === 0) throw new InputRefused('an update names at least one field to change');

	return answeredOrganization(
		await writtenRow<OrganizationRow>(context.caller, 'organization', organizationColumns, change, row.id)
	);
}

export async function crmOrganizationArchive(
	context: RecordContext,
	input: { organizationHint?: string }
): Promise<CRMArchivedResult> {
	const row = await organizationOfCRMHint(context, hintOf(input.organizationHint, 'organization'));
	const written = await writtenRow<OrganizationRow>(
		context.caller,
		'organization',
		organizationColumns,
		{ archived_at: context.now.toISOString() },
		row.id
	);
	return archivedResult(written.id, written.name, written.archived_at);
}

async function contactChange(
	context: RecordContext,
	input: CRMContactWritten,
	row: ContactRow | null
): Promise<Record<string, unknown>> {
	const change: Record<string, unknown> = {};
	if (input.name !== undefined) change.name = input.name.trim();
	if (input.email !== undefined) change.email = trimmedOr(input.email, null);
	if (input.phoneNumber !== undefined) change.phone = trimmedOr(input.phoneNumber, null);
	if (input.role !== undefined) change.title = trimmedOr(input.role, null);
	if (input.department !== undefined) change.department = trimmedOr(input.department, null);
	if (input.description !== undefined) change.description = trimmedOr(input.description, null);
	if (input.organizationHint !== undefined) {
		const organization = await organizationOfCRMHint(context, hintOf(input.organizationHint, 'organization'));
		change.organization_id = organization.id;
	} else if (!row) {
		throw new InputRefused('a contact names the organization they work at');
	}
	return change;
}

export async function crmContactList(
	context: RecordContext,
	input: CRMContactListInput
): Promise<CRMContactListResult> {
	const organizationID = input.organizationHint
		? (await organizationOfCRMHint(context, input.organizationHint)).id
		: '';
	const rows = (
		await contactsOfCompany(context.caller, input.includeArchived === true, {
			...(organizationID ? { organizationID } : {})
		})
	).filter((row) => matchesQuery([row.name, row.email, row.title], input.query));
	return { count: rows.length, contacts: rows.map(answeredContact) };
}

function refuseAContactNobodyCanReach(change: Record<string, unknown>, row: ContactRow | null): void {
	const written = (field: 'email' | 'phone'): string => {
		const value = field in change ? change[field] : row?.[field];
		return typeof value === 'string' ? value.trim() : '';
	};
	if (written('email') === '' && written('phone') === '') {
		throw new InputRefused('a contact needs an email address or a phone number');
	}
}

export async function crmContactAdd(
	context: RecordContext,
	input: CRMContactWritten
): Promise<CRMContactResult> {
	if (!input.name?.trim()) throw new InputRefused('a contact needs a name');
	const change = await contactChange(context, input, null);
	refuseAContactNobodyCanReach(change, null);
	const written = await writtenRow<ContactRow>(
		context.caller,
		'contact',
		contactColumns,
		{ company_id: context.companyID, messenger: {}, ...change },
		null
	);
	return answeredContact(written);
}

export async function crmContactUpdate(
	context: RecordContext,
	input: CRMContactWritten & { contactHint?: string }
): Promise<CRMContactResult> {
	const row = await contactOfCRMHint(context, hintOf(input.contactHint, 'contact'));
	const change = await contactChange(context, input, row);
	if (Object.keys(change).length === 0) throw new InputRefused('an update names at least one field to change');
	refuseAContactNobodyCanReach(change, row);

	return answeredContact(await writtenRow<ContactRow>(context.caller, 'contact', contactColumns, change, row.id));
}

export async function crmContactArchive(
	context: RecordContext,
	input: { contactHint?: string }
): Promise<CRMArchivedResult> {
	const row = await contactOfCRMHint(context, hintOf(input.contactHint, 'contact'));
	const written = await writtenRow<ContactRow>(
		context.caller,
		'contact',
		contactColumns,
		{ archived_at: context.now.toISOString() },
		row.id
	);
	return archivedResult(written.id, written.name, written.archived_at);
}

// A pipeline a company never registered would open a column its board does not
// draw, so an unregistered one is refused with the list rather than written.
function pipelineOf(vocabulary: CRMVocabulary, asked: string | undefined, held: string | null): string {
	const registered = vocabulary.pipelines;
	const written = asked?.trim() ?? '';
	if (!written) {
		if (held) return held;
		if (registered.length === 1) return registered[0].id;
		if (registered.length === 0) {
			throw new InputRefused('this company registered no pipeline to open a deal in; crm_vocabulary_set names them');
		}
		throw new InputRefused(
			`this company runs deals through ${registered.map((pipeline) => pipeline.name).join(', ')}; name which one`
		);
	}

	const exact = registered.find(
		(pipeline) =>
			pipeline.id.toLowerCase() === written.toLowerCase() ||
			pipeline.name.toLowerCase() === written.toLowerCase()
	);
	if (exact) return exact.id;
	if (registered.length === 0) return written;

	const contained = registered.filter((pipeline) =>
		pipeline.name.toLowerCase().includes(written.toLowerCase())
	);
	if (contained.length === 1) return contained[0].id;
	throw new LabelUnresolved(
		written,
		registered.map((pipeline) => pipeline.name),
		contained.length > 1 ? 'ambiguous' : 'unregistered'
	);
}

function stageWritten(asked: string | undefined): CRMStage | undefined {
	const written = asked?.trim();
	if (!written) return undefined;
	if (!isCRMStage(written)) throw new InputRefused(`${written} is not a stage a deal can stand at`);
	return written;
}

async function opportunityChange(
	context: RecordContext,
	vocabulary: CRMVocabulary,
	input: CRMOpportunityWritten,
	row: OpportunityRow | null
): Promise<Record<string, unknown>> {
	const change: Record<string, unknown> = {};
	if (input.title !== undefined) change.name = input.title.trim();
	if (input.business !== undefined) change.business = trimmedOr(input.business, null);
	if (input.importance !== undefined) change.importance = input.importance.trim();
	if (input.description !== undefined) change.description = trimmedOr(input.description, null);
	if (input.amount !== undefined) change.amount = roundedMoney(input.amount.amount, input.amount.currency);
	if (input.ownerPersonHint !== undefined) {
		change.owner_id = ownerOf(context, input.ownerPersonHint, row?.owner_id ?? null);
	}
	if (input.expectedCloseDate !== undefined) {
		const written = input.expectedCloseDate.trim();
		change.due_at = written ? instantWritten(context.timeZone, written, true) : null;
		change.due_time_zone = written ? context.timeZone : null;
	}
	if (input.pipeline !== undefined || !row) {
		change.pipeline_id = pipelineOf(vocabulary, input.pipeline, row?.pipeline_id ?? null);
	}
	if (input.organizationHint !== undefined || !row) {
		const organization = await organizationOfCRMHint(
			context,
			hintOf(input.organizationHint, 'organization')
		);
		change.organization_id = organization.id;
	}
	if (input.contactHint !== undefined) {
		const written = input.contactHint.trim();
		change.contact_id = written ? (await contactOfCRMHint(context, written)).id : null;
	}
	if (input.fundingRoundHint !== undefined) {
		const written = input.fundingRoundHint.trim();
		change.funding_record_id = written ? (await fundingRecordOfHint(context, written)).id : null;
	}
	return change;
}

export async function crmOpportunityList(
	context: RecordContext,
	input: CRMOpportunityListInput
): Promise<CRMOpportunityListResult> {
	const organizationID = input.organizationHint
		? (await organizationOfCRMHint(context, input.organizationHint)).id
		: '';
	const stage = stageWritten(input.stage);
	const opportunities = await opportunitiesWithActivityCounts(context.caller, input.includeArchived === true, {
		...(organizationID ? { organizationID } : {}),
		...(stage ? { stage } : {})
	});
	const rows = opportunities.filter((row) => matchesQuery([row.name, row.description], input.query));
	return {
		count: rows.length,
		opportunities: rows.map((row) => answeredOpportunity(row, activityCountOfRow(row)))
	};
}

export async function crmOpportunityAdd(
	context: RecordContext,
	input: CRMOpportunityWritten
): Promise<CRMOpportunityResult> {
	if (!input.title?.trim()) throw new InputRefused('a deal needs a title');
	const stage = stageWritten(input.stage) ?? 'waiting';
	if (crmStageSettles(stage)) {
		throw new InputRefused('a deal is opened at an open stage and closed with crm_opportunity_move');
	}

	const vocabulary = vocabularyOfCompany((await crmCompanyOf(context)).crm_vocabulary);
	const written = await writtenRow<OpportunityRow>(
		context.caller,
		'opportunity',
		opportunityColumns,
		{
			company_id: context.companyID,
			...(await opportunityChange(context, vocabulary, input, null)),
			stage_id: stage,
			stage_position: 0,
			stage_changed_at: context.now.toISOString()
		},
		null
	);
	return answeredOpportunity(written, 0);
}

export async function crmOpportunityUpdate(
	context: RecordContext,
	input: CRMOpportunityWritten & { opportunityHint?: string }
): Promise<CRMOpportunityResult> {
	const [row, company] = await Promise.all([
		opportunityOfCRMHint(context, hintOf(input.opportunityHint, 'deal')),
		crmCompanyOf(context)
	]);
	const vocabulary = vocabularyOfCompany(company.crm_vocabulary);
	const change = await opportunityChange(context, vocabulary, input, row);
	if (Object.keys(change).length === 0) throw new InputRefused('an update names at least one field to change');

	const { owner_id: ownerID, ...edit } = change;
	const edited = Object.keys(edit).length > 0
		? await writtenRow<OpportunityRow>(context.caller, 'opportunity', opportunityColumns, edit, row.id)
		: row;
	const [written, activityCount] = await Promise.all([
		ownerID === undefined || ownerID === row.owner_id
			? Promise.resolve(edited)
			: handedOverOpportunity(context, row.id, ownerID),
		activityCountForOpportunity(context.caller, row.id)
	]);
	return answeredOpportunity(written, activityCount);
}

async function handedOverOpportunity(
	context: RecordContext,
	opportunityID: string,
	ownerID: unknown
): Promise<OpportunityRow> {
	const { data, error } = await context.caller
		.rpc('crm_opportunity_hand_over', { target_opportunity_id: opportunityID, target_owner_id: ownerID })
		.single<OpportunityRow>();
	if (error) throw refusalOfPostgresError(error);
	return data;
}

export async function crmOpportunityMove(
	context: RecordContext,
	input: CRMOpportunityMoveInput,
	exchangeRates: ExchangeRateProvider
): Promise<CRMOpportunityResult> {
	const row = await opportunityOfCRMHint(context, hintOf(input.opportunityHint, 'deal'));
	const stage = stageWritten(input.stage);
	if (!stage) return reorderedOpportunity(context, row, input.position);

	const company = await crmCompanyOf(context);
	const settled = crmStageSettles(stage)
		? await settledAmountOf(exchangeRates, row, company.currency_code, input.finalAmount)
		: null;

	const { data, error } = await context.caller.rpc('crm_opportunity_close', {
		target_opportunity_id: row.id,
		target_stage_id: stage,
		target_stage_position: input.position ?? row.stage_position,
		target_stage_changed_at: input.closedAt
			? instantWritten(context.timeZone, input.closedAt)
			: context.now.toISOString(),
		target_lost_reason: input.reason?.trim() || null,
		target_base_amount: settled
	});
	if (error) throw refusalOfPostgresError(error);
	if (!data) throw new WriteNotReadBack('deal');

	const [moved, activityCount] = await Promise.all([
		opportunityByID(context.caller, row.id),
		activityCountForOpportunity(context.caller, row.id)
	]);
	if (!moved) throw new WriteNotReadBack('deal');
	return answeredOpportunity(moved, activityCount);
}

async function reorderedOpportunity(
	context: RecordContext,
	row: OpportunityRow,
	position: number | undefined
): Promise<CRMOpportunityResult> {
	if (position === undefined) throw new InputRefused('a move names the stage or the position it moves the deal to');
	const [written, activityCount] = await Promise.all([
		writtenRow<OpportunityRow>(
			context.caller,
			'opportunity',
			opportunityColumns,
			{ stage_position: position },
			row.id
		),
		activityCountForOpportunity(context.caller, row.id)
	]);
	return answeredOpportunity(written, activityCount);
}

async function settledAmountOf(
	exchangeRates: ExchangeRateProvider,
	row: OpportunityRow,
	companyCurrency: string,
	finalAmount: Money | undefined
): Promise<Money | null> {
	if (finalAmount !== undefined) {
		if (finalAmount.currency !== companyCurrency) {
			throw new InputRefused(`a final amount is in the company currency ${companyCurrency}, and this one is in ${finalAmount.currency}`);
		}
		return roundedMoney(finalAmount.amount, companyCurrency);
	}
	if (row.base_amount !== null) return null;
	if (row.amount === null) return null;
	if (row.amount.currency === companyCurrency) return null;

	const converted = await convertedAmount(exchangeRates, row.amount, companyCurrency);
	return converted.amount;
}

export async function crmOpportunityArchive(
	context: RecordContext,
	input: { opportunityHint?: string }
): Promise<CRMArchivedResult> {
	const row = await opportunityOfCRMHint(context, hintOf(input.opportunityHint, 'deal'));
	const written = await writtenRow<OpportunityRow>(
		context.caller,
		'opportunity',
		opportunityColumns,
		{ archived_at: context.now.toISOString() },
		row.id
	);
	return archivedResult(written.id, written.name, written.archived_at);
}

export async function crmVocabularyGet(context: RecordContext): Promise<CRMVocabularyResult> {
	return answeredVocabulary(vocabularyOfCompany((await crmCompanyOf(context)).crm_vocabulary));
}

export async function crmVocabularySet(
	context: RecordContext,
	input: CRMVocabularySetInput
): Promise<CRMVocabularyResult> {
	const { error } = await context.caller.rpc('crm_vocabulary_save', {
		target_vocabulary: {
			organization_types: input.organizationTypes.map(definitionWritten),
			pipelines: input.pipelines.map(definitionWritten)
		}
	});
	if (error) throw refusedVocabularyWrite(error);
	return answeredVocabulary(vocabularyOfCompany((await crmCompanyRow(context.caller)).crm_vocabulary));
}

const dependentObjectsStillExist = '2BP01';

function refusedVocabularyWrite(error: PostgresError): Refusal {
	if (error.code === dependentObjectsStillExist) return new RecordAlreadyHolds(error.message, 'crm_definition_in_use');
	return refusalOfPostgresError(error);
}

function definitionWritten(definition: CRMPipelineDefinition): Record<string, unknown> {
	return {
		id: definition.id.trim(),
		name: definition.name.trim(),
		...(definition.color?.trim() ? { color: definition.color.trim() } : {}),
		...(definition.direction?.trim() ? { direction: definition.direction.trim() } : {})
	};
}

// task_crm_references_match_organization refuses a task whose deal, contact and
// organization disagree, so the columns task_save does not carry are resolved
// against each other and written in one go.
export async function crmColumnsWritten(
	context: RecordContext,
	input: CRMColumnsWritten,
	row: CRMColumnHolder | null
): Promise<CRMLinks | null> {
	const namesNothing =
		input.organizationHint === undefined &&
		input.opportunityHint === undefined &&
		input.contactHint === undefined;
	if (namesNothing) return null;
	return linksWritten(context, input, row);
}

async function linksWritten(
	context: RecordContext,
	input: CRMColumnsWritten,
	row: CRMColumnHolder | null
): Promise<CRMLinks> {
	if (input.organizationHint !== undefined && !input.organizationHint.trim()) {
		return { organization_id: null, opportunity_id: null, contact_id: null };
	}

	const dealHint =
		input.opportunityHint === undefined ? row?.opportunity_id ?? '' : input.opportunityHint.trim();
	const deal = dealHint ? await opportunityOfCRMHint(context, dealHint) : null;
	const named = input.organizationHint
		? await organizationOfCRMHint(context, input.organizationHint)
		: null;
	if (deal && named && deal.organization_id !== named.id) {
		throw new InputRefused(`${deal.name} is a deal with another organization`);
	}

	const contactHint = input.contactHint === undefined ? row?.contact_id ?? '' : input.contactHint.trim();
	const contact = contactHint ? await contactOfCRMHint(context, contactHint) : null;
	const organizationID = deal?.organization_id ?? named?.id ?? row?.organization_id ?? null;
	return {
		organization_id: organizationID,
		opportunity_id: deal?.id ?? null,
		contact_id: contact?.id ?? null
	};
}

export async function writeCRMColumns(
	context: RecordContext,
	taskID: string,
	columns: CRMLinks | null
): Promise<void> {
	if (!columns) return;
	const { data, error } = await context.caller.rpc('task_crm_links_set', {
		target_task_id: taskID,
		target_organization_id: columns.organization_id,
		target_opportunity_id: columns.opportunity_id,
		target_contact_id: columns.contact_id
	});
	if (error) throw refusalOfPostgresError(error);
	if (data !== taskID) {
		throw new AccessRefused('only somebody taking part in this task or an admin can put it on an organization', 'task_write_forbidden');
	}
}
