import type { companyInfoGetInputSchema } from '../catalog/company';
import {
	attendanceLeavePolicySetInputSchema,
	type attendanceWorkPolicySetInputSchema,
	type companyHolidayAddInputSchema,
	type companyHolidayDeleteInputSchema,
	type companyHolidayListInputSchema,
	type companyHolidayUpdateInputSchema,
	type companySettingsUpdateInputSchema
} from '../catalog/settings';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { z } from 'zod';
import { currentAttendanceWorkPolicy, WorkPolicyInvalid, type CurrentAttendanceWorkPolicy } from '$lib/attendance/current-work-policy';
import { defaultLeavePolicy, systemLeaveTypeKind } from '$lib/attendance/leave-policy-defaults';
import { defaultWorkPolicy, initialWorkPolicyEffectiveDate } from '$lib/attendance/work-policy-defaults';
import { storedWorkPolicyRevisions } from '$lib/attendance/stored-work-policy';
import { assetBucket } from '$lib/file-store/address';
import { companyPictureKeptFrom } from '../picture-keep';
import {
	companyProfileView,
	languageAsked,
	profileOf,
	profileWithUpdate,
	type CompanyProfileUpdate
} from './company-profile';
import { titleNearness } from './hint-nearness';
import { personOfHint, representativeOfCompany, type RecordPerson } from './people';
import { HintRefused, normalized, resolveHint, titleReachOf, type HintMatcher } from './hint-resolution';
import { recordCompanyColumns, type RecordCompany, type RecordContext } from './company';
import { keepUploadedImages } from './service-files';
import { modelDataPolicyChangedBy, modelDataPolicyOf } from './model-data-policy';
import type { ServiceFileImageField } from '$lib/data-room/service-files';
import type { CompanyProfileResult } from '../catalog/company';
import type {
	AttendanceLeavePolicyResult,
	AttendanceWorkPolicyResult,
	AttendanceWorkPolicySetResult,
	CompanyHolidayListResult,
	CompanyHolidayResult,
	CompanySettingsResult
} from '../catalog/settings';
import { InputRefused, AccessRefused, RecordAlreadyHolds, refusalOfPostgresError } from '../refusal';

export type CompanySettingsUpdateInput = z.infer<typeof companySettingsUpdateInputSchema>;

export type CompanyInfoGetInput = z.infer<typeof companyInfoGetInputSchema>;

export type CompanyInfoSetInput = CompanyProfileUpdate & { representativePersonHint?: string } & Partial<Record<ServiceFileImageField, string>>;

export type CompanyHolidayListInput = z.infer<typeof companyHolidayListInputSchema>;

export type CompanyHolidayAddInput = z.infer<typeof companyHolidayAddInputSchema>;

export type CompanyHolidayUpdateInput = z.infer<typeof companyHolidayUpdateInputSchema>;

export type CompanyHolidayDeleteInput = z.infer<typeof companyHolidayDeleteInputSchema>;

export type AttendanceLeavePolicySetInput = z.infer<typeof attendanceLeavePolicySetInputSchema>;

const readableForOneHour = 60 * 60;
const leaveDaysPerMilliDay = 1000;

type StoredHoliday = {
	id: string;
	title: string;
	date: string;
	recursAnnually: boolean;
	createdAt?: string;
	updatedAt?: string;
};

async function freshCompanyRow(caller: SupabaseClient): Promise<RecordCompany> {
	const { data, error } = await caller
		.from('company')
		.select(recordCompanyColumns)
		.limit(1)
		.single<RecordCompany>();
	if (error) throw refusalOfPostgresError(error);
	return data;
}

export async function companyRowOf(context: RecordContext): Promise<RecordCompany> {
	return context.company ?? freshCompanyRow(context.caller);
}

async function writeTheCompany(
	context: RecordContext,
	change: Record<string, unknown>,
	refusal: string
): Promise<void> {
	const { data, error } = await context.caller
		.from('company')
		.update(change)
		.eq('id', context.companyID)
		.select('id');
	if (error) throw refusalOfPostgresError(error);
	if ((data ?? []).length === 0) throw new AccessRefused(refusal);
}

async function readableURLOf(caller: SupabaseClient, path: string | null): Promise<string | null> {
	if (!path) return null;
	const { data, error } = await caller.storage.from(assetBucket).createSignedUrl(path, readableForOneHour);
	if (error) throw refusalOfPostgresError(error);
	return data?.signedUrl ?? null;
}

function teamViewVisibleTo(rules: Record<string, unknown> | null): boolean {
	return rules?.teamViewVisibleToAll !== false;
}

async function settingsOfRow(
	caller: SupabaseClient,
	row: RecordCompany,
	includeProfileImage = true
): Promise<CompanySettingsResult> {
	return {
		name: row.name,
		country: row.country,
		locale: row.locale ?? '',
		timeZone: row.timezone ?? '',
		currencyCode: row.currency_code,
		workLocations: (row.work_locations ?? []).map((location) => ({
			name: location.name,
			color: location.color ?? null
		})),
		leaveDays: annualGrantDaysOf(row.rules?.attendanceLeavePolicy),
		teamViewVisibleToAll: teamViewVisibleTo(row.rules),
		...modelDataPolicyOf(row.rules),
		profileImageURL: includeProfileImage ? await readableURLOf(caller, row.profile_image) : null
	};
}

export async function companySettingsGet(context: RecordContext, input: { includeProfileImage?: boolean } = {}): Promise<CompanySettingsResult> {
	const row = await companyRowOf(context);
	return settingsOfRow(context.caller, row, input.includeProfileImage !== false);
}

export async function companySettingsUpdate(
	context: RecordContext,
	input: CompanySettingsUpdateInput
): Promise<CompanySettingsResult> {
	const change: Record<string, unknown> = {};
	if (input.name !== undefined) change.name = input.name.trim();
	if (input.locale !== undefined) change.locale = input.locale.trim();
	if (input.timeZone !== undefined) change.timezone = input.timeZone.trim();
	if (input.currencyCode !== undefined) change.currency_code = input.currencyCode.trim().toUpperCase();
	if (input.workLocations !== undefined) {
		change.work_locations = input.workLocations.map((location) => ({
			name: location.name?.trim() ?? '',
			...(location.color?.trim() ? { color: location.color.trim() } : {})
		}));
	}
	if (changesRules(input)) {
		const held = await companyRowOf(context);
		change.rules = {
			...(held.rules ?? {}),
			...(input.teamViewVisibleToAll === undefined ? {} : { teamViewVisibleToAll: input.teamViewVisibleToAll }),
			...(input.creditUsageLimit === undefined ? {} : { creditPolicy: { usageLimit: input.creditUsageLimit } }),
			...(changesModelDataPolicy(input) ? { modelDataPolicy: modelDataPolicyChangedBy(held.rules, input) } : {})
		};
	}
	if (input.leaveDays === undefined && input.profileImage === undefined && Object.keys(change).length === 0) {
		throw new InputRefused('a settings change names at least one setting to change');
	}

	if (input.profileImage !== undefined) await writeTheCompanyPicture(context, input.profileImage.trim());
	if (Object.keys(change).length > 0) {
		await writeTheCompany(context, change, 'only an administrator can change the company settings');
	}
	if (input.leaveDays !== undefined) await writeTheAnnualGrant(context, input.leaveDays);
	return settingsOfRow(context.caller, await freshCompanyRow(context.caller), true);
}

function changesRules(input: CompanySettingsUpdateInput): boolean {
	return input.teamViewVisibleToAll !== undefined || input.creditUsageLimit !== undefined || changesModelDataPolicy(input);
}

function changesModelDataPolicy(input: CompanySettingsUpdateInput): boolean {
	return input.refusesTraining !== undefined || input.zeroDataRetention !== undefined;
}

async function writeTheCompanyPicture(context: RecordContext, storagePath: string): Promise<void> {
	const { caller, accountDirectory: record, companyID, requesterID: memberID } = context;
	const path = storagePath === '' ? null : await companyPictureKeptFrom({ caller, record, companyID, memberID }, storagePath);
	await writeTheCompany(context, { profile_image: path }, 'only an administrator can change the company picture');
}

async function writeTheAnnualGrant(context: RecordContext, leaveDays: number): Promise<void> {
	const policy = await attendanceLeavePolicyGet(context);
	await attendanceLeavePolicySet(context, attendanceLeavePolicySetInputSchema.parse({
		...policy,
		balanceTrackingMode: 'managed',
		leaveTypes: policy.leaveTypes.map((leaveType) =>
			leaveType.id === 'annual'
				? { ...leaveType, grantAmountMilliDays: Math.round(leaveDays * leaveDaysPerMilliDay) }
				: leaveType
		)
	}));
}

async function headcountOf(context: RecordContext): Promise<number> {
	const { data, error } = await context.caller.rpc('my_company_headcount');
	if (error) throw refusalOfPostgresError({ code: error.code, message: `the company headcount could not be counted: ${error.message}` });
	return Number(data);
}

export async function companyInfoGet(
	context: RecordContext,
	input: CompanyInfoGetInput
): Promise<CompanyProfileResult> {
	const [row, representative, headcount] = await Promise.all([
		companyRowOf(context),
		representativeOfCompany(context.caller, context.companyID),
		headcountOf(context)
	]);
	return companyProfileView(profileOf(row.profile), languageAsked(input.language, row.locale ?? ''), headcount, representative);
}

export async function companyInfoSet(
	context: RecordContext,
	input: CompanyInfoSetInput
): Promise<CompanyProfileResult> {
	const row = await companyRowOf(context);
	const language = languageAsked(input.language, row.locale ?? '');
	const written = profileWithUpdate(profileOf(row.profile), input, language, context.now);
	const held = await representativeIDHeld(context);
	const representativeID = representativeIDAsked(context, input.representativePersonHint, held);

	await keepUploadedImages(context, input);
	await writeTheCompany(context, { profile: written }, 'only an administrator can change the company master profile');
	if (representativeID !== held) await nameTheRepresentative(context, representativeID);
	return companyProfileView(written, language, await headcountOf(context), representativeOf(context, representativeID));
}

async function representativeIDHeld(context: RecordContext): Promise<string | null> {
	const { data, error } = await context.caller
		.from('member')
		.select('id')
		.eq('company_id', context.companyID)
		.eq('is_representative', true)
		.maybeSingle<{ id: string }>();
	if (error) throw refusalOfPostgresError(error);
	return data?.id ?? null;
}

async function nameTheRepresentative(context: RecordContext, representativeID: string | null): Promise<void> {
	const { error } = await context.caller.rpc('company_representative_set', { representative: representativeID });
	if (error) throw refusalOfPostgresError(error);
}

function representativeIDAsked(context: RecordContext, hint: string | undefined, held: string | null): string | null {
	if (hint === undefined) return held;
	if (!hint.trim()) return null;
	return personOfHint(context.people, hint).personID;
}

function representativeOf(context: RecordContext, representativeID: string | null): RecordPerson | undefined {
	return context.people.find((person) => person.personID === representativeID);
}

export function holidaysHeld(rules: Record<string, unknown> | null): StoredHoliday[] {
	const held = rules?.companyHolidays;
	if (!Array.isArray(held)) return [];
	return held.filter((holiday): holiday is StoredHoliday => isStoredHoliday(holiday));
}

function isStoredHoliday(value: unknown): boolean {
	if (typeof value !== 'object' || value === null) return false;
	const holiday = value as Record<string, unknown>;
	return typeof holiday.id === 'string' && typeof holiday.title === 'string' && typeof holiday.date === 'string';
}

function answeredHoliday(holiday: StoredHoliday): CompanyHolidayResult {
	return {
		holidayID: holiday.id,
		name: holiday.title,
		date: holiday.date,
		recursAnnually: holiday.recursAnnually === true,
		createdAt: holiday.createdAt ?? null,
		updatedAt: holiday.updatedAt ?? null
	};
}

function inReadingOrder(holidays: StoredHoliday[]): StoredHoliday[] {
	return [...holidays].sort(
		(left, right) => left.date.localeCompare(right.date) || left.title.localeCompare(right.title)
	);
}

async function saveHolidays(context: RecordContext, holidays: StoredHoliday[]): Promise<void> {
	const { error } = await context.caller.rpc('company_holidays_save', { target_holidays: holidays });
	if (error) throw refusalOfPostgresError(error);
}

const holidayMatcher: HintMatcher<StoredHoliday> = {
	identifiersOf: (holiday) => [holiday.id, holiday.date],
	reachOf: titleReachOf((holiday) => holiday.title),
	nearnessTo: (holiday, hint) => titleNearness(normalized(hint), normalized(holiday.title))
};

function hintOf(offered: string | undefined): string {
	const hint = offered?.trim();
	if (!hint) throw new InputRefused('this call names the holiday it is about');
	return hint;
}

function holidayOfHint(holidays: StoredHoliday[], hint: string): StoredHoliday {
	const resolution = resolveHint(hint, holidays, holidayMatcher);
	if (resolution.outcome === 'resolved') return resolution.match;
	throw new HintRefused(
		'holiday',
		hint.trim(),
		resolution.outcome,
		resolution.candidates.map((holiday) => ({
			id: holiday.id,
			label: `${holiday.date} ${holiday.title}`
		}))
	);
}

export async function holidayOfCompanyHint(
	context: RecordContext,
	hint: string
): Promise<StoredHoliday> {
	const row = await companyRowOf(context);
	return holidayOfHint(holidaysHeld(row.rules), hint);
}

export async function companyHolidayList(
	context: RecordContext,
	input: CompanyHolidayListInput
): Promise<CompanyHolidayListResult> {
	const row = await companyRowOf(context);
	const held = inReadingOrder(holidaysHeld(row.rules));
	const kept =
		input.year === undefined
			? held
			: held.filter(
					(holiday) => holiday.recursAnnually === true || holiday.date.startsWith(`${input.year}-`)
				);
	return {
		count: kept.length,
		year: input.year ?? null,
		holidays: kept.map(answeredHoliday)
	};
}

export async function companyHolidayAdd(
	context: RecordContext,
	input: CompanyHolidayAddInput
): Promise<CompanyHolidayResult> {
	const row = await companyRowOf(context);
	const held = holidaysHeld(row.rules);
	const date = input.date?.trim();
	const name = input.name?.trim();
	if (!date) throw new InputRefused('a company holiday names the day it falls on');
	if (!name) throw new InputRefused('a company holiday needs a name');
	refuseADayAlreadyHeld(held, date, '');

	const writtenAt = context.now.toISOString();
	const added: StoredHoliday = {
		id: `company-holiday-${crypto.randomUUID().replaceAll('-', '')}`,
		title: name,
		date,
		recursAnnually: input.recursAnnually === true,
		createdAt: writtenAt,
		updatedAt: writtenAt
	};
	await saveHolidays(context, [...held, added]);
	return answeredHoliday(added);
}

export async function companyHolidayUpdate(
	context: RecordContext,
	input: CompanyHolidayUpdateInput
): Promise<CompanyHolidayResult> {
	const row = await companyRowOf(context);
	const held = holidaysHeld(row.rules);
	const holiday = holidayOfHint(held, hintOf(input.holidayHint));
	const date = input.date?.trim() || holiday.date;
	refuseADayAlreadyHeld(held, date, holiday.id);

	const written: StoredHoliday = {
		...holiday,
		title: input.name?.trim() || holiday.title,
		date,
		recursAnnually: input.recursAnnually ?? holiday.recursAnnually === true,
		updatedAt: context.now.toISOString()
	};
	await saveHolidays(
		context,
		held.map((candidate) => (candidate.id === holiday.id ? written : candidate))
	);
	return answeredHoliday(written);
}

export async function companyHolidayDelete(
	context: RecordContext,
	input: CompanyHolidayDeleteInput
): Promise<CompanyHolidayResult> {
	const row = await companyRowOf(context);
	const held = holidaysHeld(row.rules);
	const holiday = holidayOfHint(held, hintOf(input.holidayHint));

	await saveHolidays(
		context,
		held.filter((candidate) => candidate.id !== holiday.id)
	);
	return answeredHoliday(holiday);
}

function refuseADayAlreadyHeld(held: StoredHoliday[], date: string, exceptID: string): void {
	const taken = held.find((holiday) => holiday.date === date && holiday.id !== exceptID);
	if (!taken) return;
	throw new RecordAlreadyHolds(`this company already keeps ${taken.title} on ${date}`, 'record_duplicate');
}

type WorkPolicyRow = {
	member_id: string;
	work_hours: unknown;
	minimum_daily_minutes: number | null;
	work_mode: string;
	work_policy: unknown;
};

export async function workPolicyRows(context: RecordContext): Promise<WorkPolicyRow[]> {
	const { data, error } = await context.caller.rpc('attendance_work_policies');
	if (error) throw refusalOfPostgresError(error);
	if (!Array.isArray(data)) throw new Error('attendance work policies must be an array');
	return data as WorkPolicyRow[];
}

function workHoursOf(value: unknown, whose: string): unknown[][] | null {
	if (value === null || value === undefined) return null;
	if (!Array.isArray(value) || !value.every((week) => Array.isArray(week))) {
		throw new Error(`attendance work hours are invalid for ${whose}`);
	}
	return value as unknown[][];
}

function policyAnswered(stored: unknown): AttendanceWorkPolicyResult['policy'] {
	if (stored === null || stored === undefined) return null;
	return { version: 1, revisions: storedWorkPolicyRevisions(stored, 'this company') };
}

export async function attendanceWorkPolicyGet(
	context: RecordContext
): Promise<AttendanceWorkPolicyResult> {
	const rows = await workPolicyRows(context);
	const stored = rows.length > 0 ? rows[0].work_policy : null;
	const policy = policyAnswered(stored);
	return {
		timeZone: context.timeZone,
		workMode: policy
			? policy.revisions[policy.revisions.length - 1].workMode
			: rows[0]?.work_mode ?? defaultWorkPolicy().workMode,
		policy,
		people: rows.map((row) => ({
			personID: row.member_id,
			workHours: workHoursOf(row.work_hours, `member ${row.member_id}`),
			minimumDailyMinutes: row.minimum_daily_minutes
		}))
	};
}

function workPolicyAsked(input: unknown): CurrentAttendanceWorkPolicy {
	try {
		return currentAttendanceWorkPolicy(input);
	} catch (refusal) {
		if (refusal instanceof WorkPolicyInvalid) throw new InputRefused(refusal.message);
		throw refusal;
	}
}

export async function attendanceWorkPolicySet(
	context: RecordContext,
	input: z.infer<typeof attendanceWorkPolicySetInputSchema>
): Promise<AttendanceWorkPolicySetResult> {
	const asked = workPolicyAsked(input);
	const { error } = await context.caller.rpc('attendance_work_policy_save', {
		target_policy: asked
	});
	if (error) throw refusalOfPostgresError(error);

	const rows = await workPolicyRows(context);
	const policy = policyAnswered(rows.length > 0 ? rows[0].work_policy : null) ?? {
		version: 1,
		revisions: [{ ...asked, effectiveDate: initialWorkPolicyEffectiveDate }]
	};
	return {
		timeZone: context.timeZone,
		effectiveDate: policy.revisions[policy.revisions.length - 1].effectiveDate,
		policy
	};
}

export async function attendanceLeavePolicyGet(
	context: RecordContext
): Promise<AttendanceLeavePolicyResult> {
	const row = await companyRowOf(context);
	return leavePolicyAnswered(row.rules?.attendanceLeavePolicy);
}

export async function attendanceLeavePolicySet(
	context: RecordContext,
	input: AttendanceLeavePolicySetInput
): Promise<AttendanceLeavePolicyResult> {
	for (const leaveType of input.leaveTypes ?? []) {
		const systemKind = systemLeaveTypeKind(leaveType.id ?? '');
		if (systemKind === undefined && (leaveType.isSystem || leaveType.systemKind)) {
			throw new InputRefused(`leave type ${leaveType.id || leaveType.name} cannot claim a system identity`);
		}
		if (systemKind !== undefined && leaveType.isSystem && leaveType.systemKind !== systemKind) {
			throw new InputRefused(`the system leave type ${leaveType.id} cannot change its kind`);
		}
	}

	const { error } = await context.caller.rpc('attendance_leave_policy_save', {
		target_policy: { ...input, version: 2 }
	});
	if (error) throw refusalOfPostgresError(error);
	const row = await freshCompanyRow(context.caller);
	return leavePolicyAnswered(row.rules?.attendanceLeavePolicy);
}

function leavePolicyAnswered(stored: unknown): AttendanceLeavePolicyResult {
	if (isLeavePolicy(stored)) return stored;
	return unconfiguredLeavePolicy();
}

function unconfiguredLeavePolicy(): AttendanceLeavePolicyResult {
	return { ...defaultLeavePolicy(), balanceTrackingMode: 'unlimited' };
}

function annualGrantDaysOf(stored: unknown): number | null {
	const policy = leavePolicyAnswered(stored);
	if (policy.balanceTrackingMode === 'unlimited') return null;
	const annual = policy.leaveTypes.find((leaveType) => leaveType.id === 'annual');
	return annual ? annual.grantAmountMilliDays / leaveDaysPerMilliDay : null;
}

function isLeavePolicy(stored: unknown): stored is AttendanceLeavePolicyResult {
	if (typeof stored !== 'object' || stored === null) return false;
	const policy = stored as Record<string, unknown>;
	return Array.isArray(policy.leaveTypes) && typeof policy.fiscalYearStartMonth === 'number';
}
