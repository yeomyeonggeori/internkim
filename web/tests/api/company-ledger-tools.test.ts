import { afterAll, beforeAll, describe, expect, mock, test } from 'bun:test';
import { z } from 'zod';
import { addMember, asMember, controlPlane, provisionCompany, sessionForMember } from '../../src/lib/server/control-plane';
import { projectURL, publishableKey, serviceRoleKey, signingKey } from '../support/supabase-environment';
import { heldToTheContract } from './tool-answers';
import { leavesTaskLabelsUndecided } from '../../src/lib/server/public-api/record/task-labels';
import { circleListResultSchema } from '../../src/lib/data-room/schemas';
import { momentSchema, momentSpanOf } from '../../src/lib/moment';

mock.module('$env/dynamic/private', () => ({
	env: { SUPABASE_URL: projectURL, SUPABASE_SECRET_KEY: serviceRoleKey, SUPABASE_PUBLISHABLE_KEY: publishableKey, SUPABASE_JWT_SIGNING_KEY: signingKey }
}));

const { runToolOverTheRecord, previewToolOverTheRecord } = await import('../../src/lib/server/public-api/record');
const { buildCapabilityToolCatalog } = await import('../../src/lib/server/public-api/catalog/tools');
const { CapabilityAnsweredBy, protocolVersion } = await import('../../src/lib/server/public-api/catalog/protocol');

const networkHookTimeout = 60_000;
const client = controlPlane({ projectURL, serviceRoleKey });
const slug = `company-ledger-${Date.now()}`;
const now = new Date('2026-09-04T00:00:00.000Z');
const place = {
	environment: { SUPABASE_URL: projectURL, SUPABASE_SECRET_KEY: serviceRoleKey, SUPABASE_PUBLISHABLE_KEY: publishableKey, SUPABASE_JWT_SIGNING_KEY: signingKey },
	appAddress: 'http://localhost:5173'
};

let companyID = '';
let sampleID = '';
let colleagueID = '';
let adminID = '';
let sample: ReturnType<typeof asMember>;
let colleague: ReturnType<typeof asMember>;
let admin: ReturnType<typeof asMember>;

async function signedInMember(memberID: string, email: string): Promise<ReturnType<typeof asMember>> {
	const { data: account } = await client.auth.admin.createUser({ email, email_confirm: true });
	await client.from('member').update({ user_id: account.user!.id, status: 'active' }).eq('id', memberID);
	const session = await sessionForMember({ projectURL, serviceRoleKey, signingKey }, memberID);
	return asMember({ projectURL, publishableKey }, session.accessToken);
}

beforeAll(async () => {
	const provisioned = await provisionCompany(
		client,
		{ name: 'Company Ledger Test', slug, country: 'KR', locale: 'ko', timezone: 'Asia/Seoul' },
		`${slug}-admin@example.test`
	);
	companyID = provisioned.companyID;
	adminID = provisioned.adminMemberID;

	sampleID = await addMember(client, companyID, `${slug}-sample@example.test`);
	await client.from('member').update({ name: '이샘플' }).eq('id', sampleID);
	await client.from('member').update({ name: '최견본' }).eq('id', adminID);

	colleagueID = await addMember(client, companyID, `${slug}-colleague@example.test`);
	colleague = await signedInMember(colleagueID, `${slug}-colleague@example.test`);
	sample = await signedInMember(sampleID, `${slug}-sample@example.test`);
	admin = await signedInMember(adminID, `${slug}-admin@example.test`);
}, networkHookTimeout);

afterAll(async () => {
	if (!companyID) return;
	const { data: members } = await client.from('member').select('user_id').eq('company_id', companyID);
	await client.from('company').delete().eq('id', companyID);
	for (const member of members ?? []) {
		if (member.user_id) await client.auth.admin.deleteUser(member.user_id);
	}
}, networkHookTimeout);

async function asSample(name: string, input: Record<string, unknown> = {}) {
	return heldToTheContract(name, await runToolOverTheRecord(sample, client, sampleID, name, input, now, leavesTaskLabelsUndecided, [], place));
}

async function asColleague(name: string, input: Record<string, unknown> = {}) {
	return heldToTheContract(name, await runToolOverTheRecord(colleague, client, colleagueID, name, input, now, leavesTaskLabelsUndecided, [], place));
}

async function asAdmin(name: string, input: Record<string, unknown> = {}) {
	return heldToTheContract(name, await runToolOverTheRecord(admin, client, adminID, name, input, now, leavesTaskLabelsUndecided, [], place));
}

function resultOf(answer: { body: unknown }): Record<string, unknown> {
	return (answer.body as { result: Record<string, unknown> }).result;
}

function profileOf(company: unknown): Record<string, unknown> {
	return z.object({ profile: z.record(z.string(), z.unknown()) }).parse(company).profile;
}

function errorOf(answer: { body: unknown }): string {
	return (answer.body as { error?: string }).error ?? '';
}

function candidatesOf(answer: { body: unknown }): { id: string; label: string }[] {
	return (answer.body as { candidates?: { id: string; label: string }[] }).candidates ?? [];
}

function descriptorOf(name: string) {
	const catalog = buildCapabilityToolCatalog(protocolVersion);
	const descriptor = catalog.tools.find((tool) => tool.name === name);
	if (!descriptor) throw new Error(`${name} is not in the catalog`);
	return descriptor;
}

const ledgerToolNames = [
	'company_metric_record',
	'company_metric_list',
	'company_record_add',
	'company_record_list',
	'company_record_update',
	'company_record_delete',
	'company_document_register',
	'company_document_list',
	'company_document_search',
	'company_document_recall',
	'company_document_update',
	'company_document_upload',
	'company_document_download'
];

const placedFieldSchema = z.object({
	kind: z.string(), field: z.string(), categoryCode: z.string().nullable(),
	name: z.string().nullable(), nameKO: z.string().nullable(), unit: z.string().nullable(), isPublic: z.boolean()
});

function placedFields(value: unknown) {
	return z.array(placedFieldSchema).parse(value).toSorted((left, right) => left.kind.localeCompare(right.kind));
}

async function revenueField() {
	return placedFields(resultOf(await asAdmin('dataroom_get')).fields)
		.find((placed) => placed.kind === 'metric' && placed.field === 'annualRevenue');
}

describe('the ledger is the record answering', () => {
	test('every ledger tool says the record answers it and carries a typed result', () => {
		for (const name of ledgerToolNames) {
			const descriptor = descriptorOf(name);
			expect(descriptor.answeredBy).toBe(CapabilityAnsweredBy.Record);
			expect(descriptor.resultContract).toBeDefined();
		}
	});
});

describe('what the company states about itself', () => {
	test('is an administrator to record, and the record says so to anybody else', async () => {
		const refused = await asSample('company_metric_record', {
			metric: 'annualRevenue',
			period: '2025',
			basis: 'reported',
			amount: { amount: 1_200_000_000, currency: 'KRW' }
		});

		expect(refused.status).toBe(403);
		expect(errorOf(refused)).toContain('administrator');
	});

	test('records money as an amount in its own currency', async () => {
		const written = await asAdmin('company_metric_record', {
			metric: 'annualRevenue',
			period: '2025',
			basis: 'reported',
			amount: { amount: 1_200_000_000, currency: 'KRW' }
		});

		expect(written.status).toBe(200);
		expect(resultOf(written).amount).toEqual({ amount: 1_200_000_000, currency: 'KRW' });
		expect(resultOf(written)).not.toHaveProperty('usdEquivalent');
		expect(resultOf(written).value).toBeNull();
		expect(resultOf(written).period).toBe('2025');
	});

	test('takes money in any ISO currency', async () => {
		const written = await asAdmin('company_metric_record', {
			metric: 'vietnamRevenue',
			period: '2023',
			basis: 'reported',
			amount: { amount: 25_000_000_000, currency: 'VND' }
		});

		expect(written.status).toBe(200);
		expect(resultOf(written).amount).toEqual({ amount: 25_000_000_000, currency: 'VND' });
	});

	test('refuses a number that does not say whether it is expected or reported', async () => {
		const refused = await asAdmin('company_metric_record', { metric: 'annualRevenue', period: '2027', amount: { amount: 1, currency: 'KRW' } });

		expect(refused.status).toBe(400);
		expect(errorOf(refused)).toContain('input.basis');
	});

	test('replaces the expected number for a period with the reported one', async () => {
		await asAdmin('company_metric_record', { metric: 'grossMerchandise', period: '2025', basis: 'expected', value: 100 });
		const reported = await asAdmin('company_metric_record', { metric: 'grossMerchandise', period: '2025', basis: 'reported', value: 90 });
		const listed = await asAdmin('company_metric_list', { metric: 'grossMerchandise' });

		expect(resultOf(reported).basis).toBe('reported');
		expect(resultOf(listed).metrics).toEqual([expect.objectContaining({ period: '2025', basis: 'reported', value: 90 })]);
		await client.from('company_metric').delete().eq('company_id', companyID).eq('metric', 'grossMerchandise');
	});

	test('refuses a period that is not a moment', async () => {
		const refused = await asAdmin('company_metric_record', {
			metric: 'mau',
			period: '2025-Q5',
			basis: 'reported',
			value: 9_000
		});

		expect(refused.status).toBe(400);
		expect(errorOf(refused)).toContain('input.period');
	});

	test('records a half, and lists each period by when it began', async () => {
		await asAdmin('company_metric_record', { metric: 'halfRevenue', period: '2026-H2', basis: 'reported', value: 2 });
		await asAdmin('company_metric_record', { metric: 'halfRevenue', period: '2026-H1', basis: 'reported', value: 1 });
		const listed = await asAdmin('company_metric_list', { metric: 'halfRevenue' });

		expect((resultOf(listed).metrics as { period: string }[]).map((metric) => metric.period)).toEqual(['2026-H1', '2026-H2']);
	});

	test('writes the same period again rather than a second row', async () => {
		await asAdmin('company_metric_record', {
			metric: 'annualRevenue',
			period: '2025',
			basis: 'reported',
			amount: { amount: 1_300_000_000, currency: 'USD' }
		});
		const listed = await asAdmin('company_metric_list', { metric: 'annualRevenue' });

		expect(listed.status).toBe(200);
		expect(resultOf(listed).count).toBe(1);
		expect(z.array(z.object({ amount: z.object({ amount: z.number() }) })).parse(resultOf(listed).metrics)[0].amount.amount).toBe(1_300_000_000);
	});

	test('keeps one unit for a counted metric across its periods', async () => {
		await asAdmin('company_metric_record', { metric: 'installedUnits', period: '2024', basis: 'reported', value: 120, unit: 'sites' });
		const later = await asAdmin('company_metric_record', { metric: 'installedUnits', period: '2025', basis: 'reported', value: 340 });
		const listed = await asColleague('company_metric_list', { metric: 'installedUnits' });

		expect(resultOf(later).unit).toBe('sites');
		expect((resultOf(listed).metrics as { unit: string | null }[]).map((metric) => metric.unit)).toEqual(['sites', 'sites']);
		await client.from('company_metric').delete().eq('company_id', companyID).eq('metric', 'installedUnits');
	});

	test('is read by anybody who works here, and filtered by year', async () => {
		await asAdmin('company_metric_record', { metric: 'mau', period: '2024-12', basis: 'reported', value: 9_000, unit: 'people' });

		const everything = await asSample('company_metric_list');
		const recent = await asSample('company_metric_list', { fromYear: 2025 });

		expect(resultOf(everything).count).toBe(5);
		expect(resultOf(recent).count).toBe(3);
		expect((resultOf(recent).metrics as { metric: string }[]).map((metric) => metric.metric)).toEqual(['annualRevenue', 'halfRevenue', 'halfRevenue']);
	});
});

describe('what happened to the company', () => {
	let seedRecordID = '';

	test('is an administrator to add, and the record says so to anybody else', async () => {
		const refused = await asSample('company_record_add', { category: 'award', title: 'Prize nobody gave us' });

		expect(refused.status).toBe(403);
		expect(errorOf(refused)).toContain('administrator');
	});

	test('keeps the structured details the call names', async () => {
		const added = await asAdmin('company_record_add', {
			category: 'funding',
			date: '2025-12-01',
			title: 'Seed round closed',
			detail: 'Capital secured for product validation.',
			amount: { amount: 2_000_000, currency: 'USD' },
			attributes: '{"round": "Seed", "investors": "ABC Ventures", "postMoney": {"amount": 8000000, "currency": "USD"}}'
		});

		expect(added.status).toBe(200);
		expect(resultOf(added).amount).toEqual({ amount: 2_000_000, currency: 'USD' });
		expect(resultOf(added).attributes).toEqual([
			{ label: 'round', value: 'Seed' },
			{ label: 'investors', value: 'ABC Ventures' },
			{ label: 'postMoney', value: '8000000 USD' }
		]);
		seedRecordID = resultOf(added).recordID as string;
	});

	test('refuses details that are not a JSON object string', async () => {
		const refused = await asAdmin('company_record_add', {
			category: 'award',
			title: 'Award with broken details',
			attributes: 'round: Seed'
		});

		expect(refused.status).toBe(400);
		expect(errorOf(refused)).toContain('JSON object string');
	});

	test('refuses a detail that is neither text nor money', async () => {
		const refused = await asAdmin('company_record_add', {
			category: 'funding',
			title: 'Round with a broken valuation',
			attributes: '{"preMoney": {"amount": "lots", "currency": "KRW"}}'
		});

		expect(refused.status).toBe(400);
		expect(errorOf(refused)).toContain('attributes.preMoney');
	});

	test('is listed newest first and filtered by category and keyword', async () => {
		await asAdmin('company_record_add', { category: 'award', date: '2026-01-05', title: 'Design award 2025' });

		const everything = await asSample('company_record_list');
		const funding = await asSample('company_record_list', { category: 'funding' });
		const searched = await asSample('company_record_list', { query: 'ABC Ventures' });

		expect(resultOf(everything).count).toBe(2);
		expect((resultOf(everything).records as { title: string }[])[0].title).toBe('Design award 2025');
		expect(resultOf(funding).count).toBe(1);
		expect((resultOf(searched).records as { recordID: string }[])[0].recordID).toBe(seedRecordID);
	});

	test('is named by its title as readily as by its id', async () => {
		const written = await asAdmin('company_record_update', {
			recordHint: 'Seed round closed',
			title: 'Pre-seed round closed'
		});

		expect(written.status).toBe(200);
		expect(resultOf(written).recordID).toBe(seedRecordID);
		expect(resultOf(written).title).toBe('Pre-seed round closed');
		expect(resultOf(written).category).toBe('funding');
	});

	test('clears a detail given as an empty string and keeps one left out', async () => {
		const described = await asAdmin('company_record_update', { recordHint: seedRecordID, detail: 'Led by a sample fund' });
		const kept = await asAdmin('company_record_update', { recordHint: seedRecordID, status: 'completed' });
		const cleared = await asAdmin('company_record_update', { recordHint: seedRecordID, detail: '' });

		expect(resultOf(described).detail).toBe('Led by a sample fund');
		expect(resultOf(kept).detail).toBe('Led by a sample fund');
		expect(cleared.status).toBe(200);
		expect(resultOf(cleared).detail).toBeNull();
	});

	test('asks which one when a title names more than one', async () => {
		await asAdmin('company_record_add', { category: 'product', title: 'Design award 2026' });

		const asked = await asSample('company_record_list', { query: 'Design award' });
		const refused = await asAdmin('company_record_update', { recordHint: 'Design award', detail: 'Which one?' });

		expect(resultOf(asked).count).toBe(2);
		expect(refused.status).toBe(409);
		expect(errorOf(refused)).toContain('more than one');
		expect(candidatesOf(refused).length).toBe(2);
	});

	test('says what a delete would take before it takes it', async () => {
		const previewed = await previewToolOverTheRecord(
			admin,
			client,
			adminID,
			'company_record_delete',
			{ recordHint: 'Pre-seed round closed' },
			now
		);

		expect(previewed.status).toBe(200);
		expect((previewed.body as { target: { id: string; inputField: string } }).target.id).toBe(seedRecordID);
		expect((previewed.body as { target: { inputField: string } }).target.inputField).toBe('recordHint');
	});

	test('is an administrator to delete, and answers with what it took', async () => {
		const refused = await asSample('company_record_delete', { recordHint: seedRecordID });
		const deleted = await asAdmin('company_record_delete', { recordHint: seedRecordID });
		const left = await asSample('company_record_list');

		expect(refused.status).toBe(403);
		expect(deleted.status).toBe(200);
		expect(resultOf(deleted).title).toBe('Pre-seed round closed');
		expect(resultOf(left).count).toBe(2);
	});
});

describe('what the data room shows', () => {
	const profile = { brandName: { en: 'Sample' }, capital: { amount: 1000, currency: 'USD' }, bankAccount: { en: 'Sample Bank 000' } };
	let held: unknown;

	beforeAll(async () => {
		const { data } = await client.from('company').select('profile').eq('id', companyID).single<{ profile: unknown }>();
		held = data?.profile ?? {};
		await client.from('company').update({ profile }).eq('id', companyID);
	});

	afterAll(async () => {
		await client.from('company').update({ profile: held }).eq('id', companyID);
	});

	test('of the company is only the fields whose category its reader reads', async () => {
		const shownToSample = profileOf(resultOf(await asSample('dataroom_company_get')));
		const shownToAdministrator = profileOf(resultOf(await asAdmin('dataroom_company_get')));

		expect(shownToSample.brandName).toEqual([{ language: 'en', text: 'Sample' }]);
		expect(shownToSample.bankAccount).toBeUndefined();
		expect(shownToAdministrator.bankAccount).toEqual([{ language: 'en', text: 'Sample Bank 000' }]);
	});

	test('of the company holds its activity only when asked', async () => {
		expect((await asAdmin('task_add', { title: 'Sample work on the board' })).status).toBe(200);
		expect(resultOf(await asAdmin('dataroom_company_get')).activity).toBeUndefined();
		expect(resultOf(await asAdmin('dataroom_company_get', { includeActivity: true }))).toHaveProperty('activity.board');
		const { company } = resultOf(await asAdmin('dataroom_preview_get', { circleID: 'investor' }));
		expect(JSON.stringify(company)).not.toContain('"activity"');
	});

	test('to a circle is previewed before a link shares it, and no link is made', async () => {
		const preview = resultOf(await asAdmin('dataroom_preview_get', { circleID: 'investor' }));

		expect(profileOf(preview.company).capital).toEqual({ amount: 1000, currency: 'USD' });
		expect(profileOf(preview.company).bankAccount).toBeUndefined();
		expect(preview.canDownload).toBe(false);
		expect(resultOf(await asAdmin('dataroom_links_get')).links).toEqual([]);
	});

	test('to a circle that reads more than the requester is refused, whatever the preview asks', async () => {
		expect((await asSample('dataroom_preview_get', { circleID: 'leadership' })).status).toBe(403);
		expect((await asSample('dataroom_preview_get', { circleID: 'leadership', canDownload: true })).status).toBe(403);
	});
});

describe('the category data room', () => {
	test('places people in circles and creates and revokes code-protected links', async () => {
		const assigned = await asAdmin('circle_member_update', {
			memberID: sampleID, circleIDs: ['finance']
		});
		expect(assigned.status).toBe(200);
		const created = await asSample('dataroom_link_add', {
			circleID: 'finance', label: 'Sample finance review'
		});
		expect(created.status).toBe(200);
		const linkID = resultOf(created).linkID;
		expect(resultOf(created).accessCode).toMatch(/^[0-9]{6}$/);
		expect(resultOf(created).url).toBe(`${place.appAddress}/share/links/${linkID}`);
		const listed = await asSample('dataroom_links_get');
		expect(listed.status).toBe(200);
		expect(resultOf(listed).links).toEqual(expect.arrayContaining([expect.objectContaining({ id: linkID })]));
		const revoked = await asSample('dataroom_link_delete', { linkID });
		expect(revoked.status).toBe(200);
		const restored = await asAdmin('circle_member_update', {
			memberID: sampleID, circleIDs: ['member']
		});
		expect(restored.status).toBe(200);
	});
	test('starts with the default template and opens live scopes to the people of a custom circle', async () => {
		const initial = await asAdmin('dataroom_get');
		expect(resultOf(initial).canManage).toBe(true);
		expect(resultOf(initial).categories).toHaveLength(48);
		const category = await asAdmin('dataroom_category_update', {
			code: 'FZ', parent: 'F', slug: 'custom', name: 'Custom finance', nameKO: '추가 재무', description: 'Company-specific finance records.'
		});
		expect(category.status).toBe(200);
		const circle = await asAdmin('circle_update', {
			id: 'room-test', name: 'Sample finance reader', readableCategories: ['F', 'FS']
		});
		expect(circle.status).toBe(200);
		const filed = await asAdmin('company_document_register', {
			documentType: 'report', categoryCode: 'FZ', title: 'Sample categorized statement', summary: 'A sample financial record.'
		});
		expect(filed.status).toBe(200);
		expect(resultOf(await asSample('company_document_list', { categoryCode: 'F' })).count).toBe(0);
		const joined = await asAdmin('circle_member_update', { memberID: sampleID, circleIDs: ['member', 'room-test'] });
		expect(joined.status).toBe(200);
		const { circles } = circleListResultSchema.parse(resultOf(await asSample('circle_list')));
		expect(circles.find((listed) => listed.id === 'room-test'))
			.toEqual({
				id: 'room-test', name: 'Sample finance reader', isDefault: false, readableCategories: ['F'], memberIDs: [sampleID],
				channelName: null, channelID: null
			});
		expect(resultOf(await asSample('company_document_list', { categoryCode: 'F' })).count).toBe(1);
		const left = await asAdmin('circle_member_update', { memberID: sampleID, circleIDs: ['member'] });
		expect(left.status).toBe(200);
		expect(resultOf(await asSample('company_document_list', { categoryCode: 'F' })).count).toBe(0);
	});

	test('gives a circle a channel of its own and deletes it only by its exact name', async () => {
		const refused = await asSample('circle_channel_add', { circleID: 'finance', name: 'Sample finance' });
		expect(refused.status).toBe(403);
		const added = await asAdmin('circle_channel_add', { circleID: 'finance', name: 'Sample finance' });
		expect(added.status).toBe(200);
		const listed = circleListResultSchema.parse(resultOf(await asSample('circle_list'))).circles;
		expect(listed.find((circle) => circle.id === 'finance')).toMatchObject({ channelName: 'Sample finance', channelID: null });
		const twice = await asAdmin('circle_channel_add', { circleID: 'finance', name: 'Another finance' });
		expect(twice.status).toBe(409);
		const misnamed = await asAdmin('circle_channel_delete', { circleID: 'finance', name: 'sample finance' });
		expect(misnamed.status).toBe(422);
		const deleted = await asAdmin('circle_channel_delete', { circleID: 'finance', name: 'Sample finance' });
		expect(deleted.status).toBe(200);
		const after = circleListResultSchema.parse(resultOf(await asSample('circle_list'))).circles;
		expect(after.find((circle) => circle.id === 'finance')).toMatchObject({ channelName: null });
	});

	test('lets an administrator, and nobody else, choose who sees a company field', async () => {
		const refused = await asSample('dataroom_field_update', { kind: 'profile', field: 'capital', categoryCode: 'GP' });
		expect(refused.status).toBeGreaterThanOrEqual(400);
		const moved = await asAdmin('dataroom_field_update', { kind: 'profile', field: 'capital', categoryCode: 'GP' });
		expect(moved.status).toBe(200);
		expect(placedFields(resultOf(await asAdmin('dataroom_get')).fields).filter((placed) => placed.field === 'capital'))
			.toEqual([{ kind: 'profile', field: 'capital', categoryCode: 'GP', name: null, nameKO: null, unit: null, isPublic: false }]);
		const restored = await asAdmin('dataroom_field_update', { kind: 'profile', field: 'capital', categoryCode: 'CO' });
		expect(restored.status).toBe(200);
	});

	test('a metric and a record category of one key are placed apart', async () => {
		const moved = await asAdmin('dataroom_field_update', { kind: 'metric', field: 'history', categoryCode: 'FS' });
		expect(moved.status).toBe(200);
		const history = placedFields(resultOf(await asAdmin('dataroom_get')).fields).filter((placed) => placed.field === 'history');
		expect(history.map((placed) => [placed.kind, placed.categoryCode])).toEqual([['metric', 'FS'], ['record', 'GP']]);
		const unplaced = await asAdmin('dataroom_field_update', { kind: 'metric', field: 'history' });
		expect(unplaced.status).toBe(200);
	});

	test('names a field the way the company says it, keeping where it is shown', async () => {
		const refused = await asSample('dataroom_field_name_update', { kind: 'metric', field: 'annualRevenue', nameKO: '연 매출액' });
		expect(refused.status).toBeGreaterThanOrEqual(400);
		const named = await asAdmin('dataroom_field_name_update', {
			kind: 'metric', field: 'annualRevenue', name: 'Yearly revenue', nameKO: '연 매출액'
		});
		expect(named.status).toBe(200);
		expect(await revenueField()).toEqual({ kind: 'metric', field: 'annualRevenue', categoryCode: 'FS', name: 'Yearly revenue', nameKO: '연 매출액', unit: null, isPublic: false });
		const blank = await asAdmin('dataroom_field_name_update', { kind: 'metric', field: 'annualRevenue', nameKO: ' ' });
		expect(blank.status).toBe(200);
		expect(await revenueField()).toMatchObject({ name: null, nameKO: null });
		const cleared = await asAdmin('dataroom_field_name_update', { kind: 'metric', field: 'annualRevenue' });
		expect(cleared.status).toBe(200);
		expect(await revenueField()).toMatchObject({ categoryCode: 'FS', name: null, nameKO: null });
	});

	test('puts a document on the public page only when an administrator says so, and takes it off', async () => {
		const filed = await asAdmin('company_document_register', {
			documentType: 'report', categoryCode: 'GP', title: 'Sample company introduction', summary: 'A sample introduction.'
		});
		const documentID = resultOf(filed).documentID;
		expect((await asSample('dataroom_publication_update', { documentHint: documentID, isPublic: true })).status).toBe(403);
		const published = await asAdmin('dataroom_publication_update', { documentHint: documentID, isPublic: true });
		expect(resultOf(published)).toEqual({ documentID, isPublic: true });
		expect(resultOf(await asAdmin('dataroom_get')).publicDocumentIDs).toContain(documentID);
		const withdrawn = await asAdmin('dataroom_publication_update', { documentHint: documentID, isPublic: false });
		expect(resultOf(withdrawn)).toEqual({ documentID, isPublic: false });
		expect(resultOf(await asAdmin('dataroom_get')).publicDocumentIDs).not.toContain(documentID);

		const inbox = await asAdmin('company_document_register', { documentType: 'report', categoryCode: 'X', title: 'Sample unsorted file', summary: 'A sample file not yet classified.' });
		expect((await asAdmin('dataroom_publication_update', { documentHint: resultOf(inbox).documentID, isPublic: true })).status).toBe(422);
	});

	test('puts a company page field on the public page by its kind, keeping where it is placed', async () => {
		expect((await asSample('dataroom_publication_update', { kind: 'metric', field: 'annualRevenue', isPublic: true })).status).toBeGreaterThanOrEqual(400);
		const published = await asAdmin('dataroom_publication_update', { kind: 'metric', field: 'annualRevenue', isPublic: true });
		expect(resultOf(published)).toEqual({ kind: 'metric', field: 'annualRevenue', isPublic: true });
		expect(await revenueField()).toMatchObject({ categoryCode: 'FS', isPublic: true });
		const withdrawn = await asAdmin('dataroom_publication_update', { kind: 'metric', field: 'annualRevenue', isPublic: false });
		expect(withdrawn.status).toBe(200);
		expect(await revenueField()).toMatchObject({ categoryCode: 'FS', isPublic: false });
		expect((await asAdmin('dataroom_publication_update', { field: 'annualRevenue', isPublic: true })).status).toBe(400);
	});

	test('names a default circle in the company language and never renames it', async () => {
		const { circles } = circleListResultSchema.parse(resultOf(await asAdmin('circle_list')));
		expect(circles.find((circle) => circle.id === 'leadership')).toMatchObject({ isDefault: true });
		const renamed = await asAdmin('circle_update', { id: 'leadership', name: 'Bosses', readableCategories: ['F'] });
		expect(renamed.status).toBe(422);
	});

	test('a colleague cannot widen what their own circle reads', async () => {
		const refused = await asSample('circle_update', {
			id: 'member', readableCategories: ['F']
		});
		expect(refused.status).toBe(403);
	});
});

describe('the document ledger', () => {
	let quoteID = '';

	test('is registered by whoever asked for the document, with its number and where to save it', async () => {
		const registered = await asSample('company_document_register', {
			documentType: 'quote',
			title: 'ABC Trading onboarding consulting quote',
			counterpart: 'ABC Trading',
			language: 'ko',
			summary: 'A quote for onboarding consulting, 12,000,000 KRW, payable within 30 days of delivery.'
		});

		expect(registered.status).toBe(200);
		expect(resultOf(registered).documentNumber).toBe('Q-2026-001');
		expect(resultOf(registered).kind).toBe('issued');
		expect(resultOf(registered).requesterID).toBe(sampleID);
		expect(resultOf(registered)).not.toHaveProperty('storageDirectory');
		expect(Date.parse(String(resultOf(registered).createdAt))).toBeGreaterThan(Date.now() - 60_000);
		expect(resultOf(registered).updatedAt).toBe(resultOf(registered).createdAt);
		expect(resultOf(registered).sizeBytes).toBeNull();
		quoteID = resultOf(registered).documentID as string;
	});

	test('hands the next number to the next document of the same type', async () => {
		const second = await asAdmin('company_document_register', {
			documentType: 'quote',
			title: 'BCD Manufacturing quote',
			categoryCode: 'SS',
			counterpart: 'BCD Manufacturing',
			summary: 'A quote for a second engagement.'
		});

		expect(resultOf(second).documentNumber).toBe('Q-2026-002');
	});

	test('numbers a second colleague\'s document after one it cannot see', async () => {
		const first = await asSample('company_document_register', { documentType: 'invoice', title: 'Sample invoice one', summary: 'The first sample invoice.' });
		const second = await asColleague('company_document_register', { documentType: 'invoice', title: 'Sample invoice two', summary: 'The second sample invoice.' });

		expect(resultOf(first).documentNumber).toBe('INV-2026-001');
		expect(second.status).toBe(200);
		expect(resultOf(second).documentNumber).toBe('INV-2026-002');
		expect(resultOf(await asColleague('company_document_list', { type: 'invoice' })).count).toBe(1);
	});

	test('gives a received document no number of ours', async () => {
		const received = await asSample('company_document_register', {
			kind: 'received',
			documentType: 'award-certificate',
			title: 'Excellence award certificate',
			categoryCode: 'GP',
			counterpart: 'The Ministry',
			summary: 'The certificate naming the reason the award was given.'
		});

		expect(resultOf(received).documentNumber).toBeNull();
		expect(resultOf(received).kind).toBe('received');
	});

	test('is listed newest first and filtered by type and counterpart', async () => {
		const quotes = await asAdmin('company_document_list', { type: 'quote' });
		const counterpart = await asSample('company_document_list', { counterpart: 'abc trading' });

		expect(resultOf(quotes).count).toBe(2);
		expect(resultOf(counterpart).count).toBe(1);
		expect((resultOf(counterpart).documents as { documentID: string }[])[0].documentID).toBe(quoteID);
	});

	test('answers a question with the documents nearest to it', async () => {
		const found = await asSample('company_document_search', {
			query: 'ABC Trading onboarding',
			limit: 3
		});

		expect(found.status).toBe(200);
		expect(resultOf(found).count).toBeGreaterThan(0);
		expect((resultOf(found).documents as { documentID: string }[])[0].documentID).toBe(quoteID);
	});

	test('recalls the documents a request names, one sentence each, and none for a request naming nothing', async () => {
		const recalled = await asSample('company_document_recall', {
			query: 'What did we promise ABC Trading for the onboarding, and by when?',
			limit: 3
		});

		expect(recalled.status).toBe(200);
		const facts = resultOf(recalled).facts as { id: string; content: string }[];
		expect(facts.find((fact) => fact.id === quoteID)?.content).toContain('ABC Trading onboarding consulting quote');

		const unrelated = await asSample('company_document_recall', {
			query: 'Book the design review for three tomorrow afternoon',
			limit: 3
		});
		expect(resultOf(unrelated).facts).toEqual([]);
	});

	test('lists what changed for an index, oldest first, and answers only the candidates the requester may read', async () => {
		const restricted = await asAdmin('company_document_register', {
			documentType: 'report', categoryCode: 'FS', title: 'Sample restricted statement', summary: 'A record the sample may not read.'
		});
		const restrictedID = resultOf(restricted).documentID as string;

		const listed = await asSample('company_document_recall', { changedAfter: '1970-01-01T00:00:00Z', limit: 100 });
		expect(listed.status).toBe(200);
		const facts = resultOf(listed).facts as { id: string; changedAt: string }[];
		expect(resultOf(listed).frame).toBe('Data room document ""');
		expect(facts.map((fact) => fact.id)).toContain(quoteID);
		expect(facts.map((fact) => fact.id)).not.toContain(restrictedID);
		expect(facts.map((fact) => Date.parse(fact.changedAt))).toEqual(facts.map((fact) => Date.parse(fact.changedAt)).toSorted((left, right) => left - right));

		const [first, ...rest] = facts;
		const next = await asSample('company_document_recall', { changedAfter: first.changedAt, changedAfterID: first.id, limit: 100 });
		expect((resultOf(next).facts as { id: string }[]).map((fact) => fact.id)).toEqual(rest.map((fact) => fact.id));

		const nearby = await asSample('company_document_recall', {
			query: 'Book the design review for three tomorrow afternoon',
			candidates: [restrictedID, quoteID]
		});
		expect((resultOf(nearby).facts as { id: string }[]).map((fact) => fact.id)).toEqual([quoteID]);
		await client.from('company_document').delete().eq('id', restrictedID);
	});

	test('follows a file that was saved under a path, named by its document number', async () => {
		const written = await asSample('company_document_update', {
			documentHint: 'Q-2026-001',
			filePath: 'shared/documents/quote/abc-trading.md'
		});

		expect(written.status).toBe(200);
		expect(resultOf(written).documentID).toBe(quoteID);
		expect(resultOf(written).filePath).toBe('shared/documents/quote/abc-trading.md');
		expect(resultOf(written).title).toBe('ABC Trading onboarding consulting quote');
	});

	test('says so when the document nobody registered is named', async () => {
		const refused = await asSample('company_document_update', {
			documentHint: 'Q-2026-999',
			title: 'A document that is not there'
		});

		expect(refused.status).toBe(409);
		expect((refused.body as { errorCode?: string }).errorCode).toBeDefined();
	});
});

describe('the data room', () => {
	const digest = 'a'.repeat(64);
	let statementID = '';
	let briefID = '';

	test('refuses a member filing in a category their circles do not read', async () => {
		const refused = await asSample('company_document_register', {
			kind: 'internal',
			documentType: 'financial-statement',
			title: '2025 financial statement',
			summary: 'The audited statement for 2025.',
			categoryCode: 'FS'
		});

		expect(refused.status).toBe(403);
	});

	test('files a document in a category with the frontmatter the standard names', async () => {
		const registered = await asAdmin('company_document_register', {
			kind: 'internal',
			documentType: 'financial-statement',
			title: '2025 financial statement',
			summary: 'The audited statement for 2025.',
			categoryCode: 'FS',
			date: '2026-03-31',
			period: '2025',
			status: 'current',
			sha256: digest,
			tags: ['audit', 'annual']
		});

		expect(registered.status).toBe(200);
		expect(resultOf(registered).categoryCode).toBe('FS');
		expect(resultOf(registered).tags).toEqual(['audit', 'annual']);
		expect(resultOf(registered).published).toBeNull();
		statementID = resultOf(registered).documentID as string;
	});

	test('does not exist for a member whose circles do not read its category', async () => {
		const forSample = await asSample('company_document_list', { categoryCode: 'FS' });
		const forAdmin = await asAdmin('company_document_list', { categoryCode: 'FS' });

		expect(resultOf(forSample).count).toBe(0);
		expect(resultOf(forAdmin).count).toBe(1);
	});

	test('is superseded by a document in the same category, never overwritten', async () => {
		const restated = await asAdmin('company_document_register', {
			kind: 'internal',
			documentType: 'financial-statement',
			title: '2025 financial statement, restated',
			summary: 'The 2025 statement restated after the audit adjustment.',
			categoryCode: 'FS',
			supersedesHint: '2025 financial statement'
		});

		expect(restated.status).toBe(200);
		expect(resultOf(restated).supersedes).toBe(statementID);
	});

	test('names the original by its category, its name and its document', async () => {
		const registered = await asSample('company_document_register', {
			kind: 'internal',
			documentType: 'product-brief',
			title: 'internkim product brief',
			summary: 'What internkim is, for a member who asks.',
			categoryCode: 'PO',
			sha256: digest
		});
		briefID = resultOf(registered).documentID as string;

		const signed = await asSample('company_document_upload', { documentHint: briefID, originalFileName: 'InternKim Brief.pdf' });
		expect(signed.status).toBe(200);
		expect(resultOf(signed).storagePath).toBe(`${companyID}/dataroom/P/PO/internkim-brief.${briefID}.pdf`);
		const put = await fetch(String(resultOf(signed).uploadURL), {
			method: 'PUT',
			headers: { 'content-type': 'application/pdf' },
			body: '%PDF the brief'
		});
		expect(put.ok).toBe(true);
	});

	test('refuses an upload for a document the member may not change', async () => {
		const refused = await asSample('company_document_upload', { documentHint: statementID, originalFileName: 'statement.pdf' });

		expect(refused.status).toBeGreaterThanOrEqual(400);
	});

	test('hands a derived file back from beside its original', async () => {
		const signed = await asSample('company_document_upload', { documentHint: briefID, fileName: 'content.txt' });
		expect(resultOf(signed).storagePath).toBe(`${companyID}/dataroom/P/PO/internkim-brief.${briefID}.content.txt`);
		const put = await fetch(String(resultOf(signed).uploadURL), {
			method: 'PUT',
			headers: { 'content-type': 'text/plain' },
			body: 'the derived text'
		});
		expect(put.ok).toBe(true);

		const download = await asSample('company_document_download', { documentHint: briefID, fileName: 'content.txt' });
		expect(download.status).toBe(200);
		const fetched = await fetch(String(resultOf(download).downloadURL));
		expect(await fetched.text()).toBe('the derived text');
	});

	test('keeps the files where they are when a member may not reclassify', async () => {
		const refused = await asSample('company_document_update', { documentHint: briefID, categoryCode: 'GP' });
		expect(refused.status).toBe(403);

		const download = await asSample('company_document_download', { documentHint: briefID, fileName: 'content.txt' });
		expect(resultOf(download).storagePath).toBe(`${companyID}/dataroom/P/PO/internkim-brief.${briefID}.content.txt`);
		expect(await (await fetch(String(resultOf(download).downloadURL))).text()).toBe('the derived text');
	});

	test('moves the files with the document when an administrator reclassifies it', async () => {
		const moved = await asAdmin('company_document_update', { documentHint: briefID, categoryCode: 'GP' });
		expect(moved.status).toBe(200);
		expect(resultOf(moved).storagePath).toBe(`${companyID}/dataroom/G/GP/internkim-brief.${briefID}.pdf`);

		const download = await asSample('company_document_download', { documentHint: briefID, fileName: 'content.txt' });
		expect(resultOf(download).storagePath).toBe(`${companyID}/dataroom/G/GP/internkim-brief.${briefID}.content.txt`);
		expect(await (await fetch(String(resultOf(download).downloadURL))).text()).toBe('the derived text');
	});

	test('reclassifies a document whose original was named but never uploaded', async () => {
		const registered = await asSample('company_document_register', {
			kind: 'internal',
			documentType: 'memo',
			title: 'unsent memo',
			summary: 'A memo whose file never arrived.'
		});
		const memoID = resultOf(registered).documentID as string;
		await asSample('company_document_upload', { documentHint: memoID, originalFileName: 'memo.txt' });

		const moved = await asAdmin('company_document_update', { documentHint: memoID, categoryCode: 'GC' });
		expect(moved.status).toBe(200);
		expect(resultOf(moved).storagePath).toBe(`${companyID}/dataroom/G/GC/memo.${memoID}.txt`);
	});

	test('says so when the named document keeps no file', async () => {
		const refused = await asSample('company_document_download', { documentHint: 'Q-2026-001' });

		expect(refused.status).toBe(404);
	});
});

describe('the round being raised and who holds the company', () => {
	let seriesAID = '';

	test('a round being raised is a funding record in progress until it closes', async () => {
		const raising = await asAdmin('company_record_add', {
			category: 'funding',
			date: '2026-12-18',
			title: 'Series A',
			amount: { amount: 20_000_000_000, currency: 'KRW' },
			status: 'in_progress'
		});
		expect(raising.status).toBe(200);
		expect(resultOf(raising).status).toBe('in_progress');
		seriesAID = resultOf(raising).recordID as string;

		const closed = await asAdmin('company_record_update', { recordHint: seriesAID, status: 'completed' });
		expect(resultOf(closed).status).toBe('completed');
	});

	test('only an administrator keeps the ledger, and says so instead of showing it empty', async () => {
		const refusedWrite = await asSample('company_equity_add', {
			effectiveDate: '2021-03-15', holder: 'Sample Kim', holderKind: 'founder', shares: 600_000
		});
		const refusedRead = await asSample('company_equity_list');

		expect(refusedWrite.status).toBe(403);
		expect(refusedRead.status).toBe(403);
		expect(errorOf(refusedRead)).toContain('administrator');
	});

	test('sums its lines into holdings, as of any day', async () => {
		await asAdmin('company_equity_add', { effectiveDate: '2021-03-15', holder: 'Sample Kim', holderKind: 'founder', shares: 600_000 });
		await asAdmin('company_equity_add', { effectiveDate: '2022-03-01', holder: 'Option pool', holderKind: 'option_pool', securityClass: 'options', shares: 100_000 });
		const issued = await asAdmin('company_equity_add', {
			effectiveDate: '2026-12-18', holder: 'Sample Ventures Fund I', holderKind: 'investor', securityClass: 'RCPS',
			shares: 300_000, fundingRoundHint: 'Series A'
		});
		expect(resultOf(issued).fundingRecordID).toBe(seriesAID);

		const now = resultOf(await asAdmin('company_equity_list', { asOfDate: '2026-12-31' }));
		expect(now.totalShares).toBe(1_000_000);
		expect((now.holdings as { holder: string; percent: number }[]).map((holding) => [holding.holder, holding.percent]))
			.toEqual([['Sample Kim', 60], ['Sample Ventures Fund I', 30], ['Option pool', 10]]);

		const beforeTheRound = resultOf(await asAdmin('company_equity_list', { asOfDate: '2026-12-17' }));
		expect(beforeTheRound.totalShares).toBe(700_000);
	});

	test('refuses a line that moves no shares', async () => {
		const refused = await asAdmin('company_equity_add', { effectiveDate: '2026-01-01', holder: 'Sample Kim', holderKind: 'founder', shares: 0 });

		expect(refused.status).toBe(400);
	});

	test('deletes a wrong line by its id and nothing else', async () => {
		const wrong = await asAdmin('company_equity_add', { effectiveDate: '2026-02-01', holder: 'Typo Holder', holderKind: 'other', shares: 5 });
		const wrongID = resultOf(wrong).entryID as string;

		const deleted = await asAdmin('company_equity_delete', { entryHint: wrongID });
		expect(resultOf(deleted).entryID).toBe(wrongID);

		const again = await asAdmin('company_equity_delete', { entryHint: wrongID });
		expect(again.status).toBe(409);
		expect((again.body as { errorCode?: string }).errorCode).toBe('company_equity_entry_not_found');
		expect(resultOf(await asAdmin('company_equity_list', { asOfDate: '2026-12-31' })).totalShares).toBe(1_000_000);
	});
});

describe('when something happened, as precisely as the company knows it', () => {
	test('takes a year, a half, a quarter, a month or a day, and lists them by when each began', async () => {
		const periods = ['2024', '2025-H2', '2025-Q3', '2025-07', '2025-07-31', '2025-08'];
		for (const period of periods) {
			const added = await asAdmin('company_record_add', { category: 'period-sample', date: period, title: `Happened ${period}` });
			expect(resultOf(added).date).toBe(period);
		}

		const listed = await asSample('company_record_list', { category: 'period-sample' });

		expect((resultOf(listed).records as { date: string }[]).map((record) => record.date)).toEqual([
			'2025-08',
			'2025-07-31',
			'2025-H2',
			'2025-Q3',
			'2025-07',
			'2024'
		]);
	});

	test('refuses a date that names no moment', async () => {
		for (const period of ['2025-13', '2025-Q5', '2025-02-30', 'July 2025']) {
			const refused = await asAdmin('company_record_add', { category: 'period-sample', date: period, title: `Never ${period}` });
			expect([400, 422]).toContain(refused.status);
		}
	});

	test('is the same moment to the web and to the database', async () => {
		const candidates = ['2025', '2025-H1', '2025-H3', '2025-Q4', '2025-Q0', '2025-12', '2025-00', '2024-02-29', '2025-02-29', '2025-04-31', '25-07', '2025-7'];
		for (const candidate of candidates) {
			const { error } = await client
				.from('company_record')
				.insert({ company_id: companyID, category: 'period-conformance', record_date: candidate, title: candidate });
			const isWebPeriod = momentSchema.safeParse(candidate).success && momentSpanOf(candidate) !== undefined;
			expect({ candidate, isDatabasePeriod: !error }).toEqual({ candidate, isDatabasePeriod: isWebPeriod });
		}
		await client.from('company_record').delete().eq('company_id', companyID).eq('category', 'period-conformance');
	});
});
