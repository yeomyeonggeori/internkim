import { z } from 'zod';
import { moneySchema } from '$lib/money';
import { companyActivitySchema } from './activity';
import { companyRecordSchema, dataRoomCompanySchema, type DataRoomCompany } from './company';
import { companyFieldKindSchema } from './model';

const localizedFields = ['name', 'brandName', 'slogan', 'description', 'address', 'officeAddress', 'jurisdiction', 'bankAccount'] as const;

const writtenInSchema = z.array(z.strictObject({ language: z.string(), text: z.string() }));
const legalAttributeSchema = z.strictObject({ language: z.string(), label: z.string(), value: z.string() });
const recordAttributeSchema = z.strictObject({
	label: z.string(),
	value: z.string().optional(),
	amount: moneySchema.optional()
}).describe('One detail of a record: a value, or an amount when it is money.');
const statusCountSchema = z.strictObject({ status: z.string(), count: z.number().int() });
const activityPersonSchema = z.strictObject({
	key: z.string().describe('What the tasks and the teams above name this person by.'),
	name: z.string(),
	image: z.string().optional()
});
const boardSchema = companyActivitySchema.shape.board.unwrap();

export const companyAnswerSchema = dataRoomCompanySchema.extend({
	profile: dataRoomCompanySchema.shape.profile.extend({
		name: writtenInSchema.optional(),
		brandName: writtenInSchema.optional(),
		slogan: writtenInSchema.optional(),
		description: writtenInSchema.optional(),
		address: writtenInSchema.optional(),
		officeAddress: writtenInSchema.optional(),
		jurisdiction: writtenInSchema.optional(),
		bankAccount: writtenInSchema.optional(),
		legalAttributes: z.array(legalAttributeSchema).optional()
	}),
	records: z.array(companyRecordSchema.extend({ attributes: z.array(recordAttributeSchema) })),
	fieldNames: z.array(z.strictObject({ kind: companyFieldKindSchema, field: z.string(), names: writtenInSchema })).optional(),
	activity: companyActivitySchema.extend({
		board: boardSchema.extend({ counts: z.array(statusCountSchema) }).optional(),
		people: z.array(activityPersonSchema)
	}).optional()
});

export type CompanyAnswer = z.infer<typeof companyAnswerSchema>;

type LocalizedText = Record<string, string>;
type WrittenIn = z.infer<typeof writtenInSchema>;

export function companyAnswerOf(company: DataRoomCompany): CompanyAnswer {
	const { profile, records, fieldNames, activity, ...rest } = company;
	return companyAnswerSchema.parse({
		...rest,
		profile: {
			...profile,
			...Object.fromEntries(localizedFields.map((field) => [field, writtenIn(profile[field])])),
			legalAttributes: profile.legalAttributes && legalAttributesOf(profile.legalAttributes)
		},
		records: records.map((record) => ({ ...record, attributes: recordAttributesOf(record.attributes) })),
		fieldNames: fieldNames?.map((named) => ({ ...named, names: writtenIn(named.names) })),
		activity: activity && {
			...activity,
			board: activity.board && {
				...activity.board,
				counts: Object.entries(activity.board.counts).map(([status, count]) => ({ status, count }))
			},
			people: Object.entries(activity.people).map(([key, person]) => ({ key, ...person }))
		}
	});
}

export function companyOfAnswer(answered: unknown): DataRoomCompany {
	const { profile, records, fieldNames, activity, ...rest } = companyAnswerSchema.parse(answered);
	return dataRoomCompanySchema.parse({
		...rest,
		profile: {
			...profile,
			...Object.fromEntries(localizedFields.map((field) => [field, localizedText(profile[field])])),
			legalAttributes: profile.legalAttributes && legalAttributesByLanguage(profile.legalAttributes)
		},
		records: records.map((record) => ({
			...record,
			attributes: Object.fromEntries(record.attributes.map(({ label, value, amount }) => [label, amount ?? value ?? '']))
		})),
		fieldNames: fieldNames?.map((named) => ({ ...named, names: localizedText(named.names) })),
		activity: activity && {
			...activity,
			board: activity.board && {
				...activity.board,
				counts: Object.fromEntries(activity.board.counts.map(({ status, count }) => [status, count]))
			},
			people: Object.fromEntries(activity.people.map(({ key, ...person }) => [key, person]))
		}
	});
}

function writtenIn(text: LocalizedText | undefined): WrittenIn | undefined {
	return text && Object.entries(text).map(([language, written]) => ({ language, text: written }));
}

function localizedText(written: WrittenIn | undefined): LocalizedText | undefined {
	return written && Object.fromEntries(written.map(({ language, text }) => [language, text]));
}

function legalAttributesOf(byLanguage: Record<string, Record<string, string>>): z.infer<typeof legalAttributeSchema>[] {
	return Object.entries(byLanguage).flatMap(([language, attributes]) =>
		Object.entries(attributes).map(([label, value]) => ({ language, label, value }))
	);
}

function legalAttributesByLanguage(attributes: z.infer<typeof legalAttributeSchema>[]): Record<string, Record<string, string>> {
	const byLanguage: Record<string, Record<string, string>> = {};
	for (const { language, label, value } of attributes) {
		byLanguage[language] = { ...byLanguage[language], [label]: value };
	}
	return byLanguage;
}

function recordAttributesOf(attributes: Record<string, unknown>): z.infer<typeof recordAttributeSchema>[] {
	return Object.entries(attributes)
		.filter(([, value]) => value !== null && value !== undefined)
		.map(([label, value]) => {
			const money = moneySchema.safeParse(value);
			if (money.success) return { label, amount: money.data };
			return { label, value: typeof value === 'string' ? value : JSON.stringify(value) };
		});
}
