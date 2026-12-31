import { describe, expect, test } from 'bun:test';
import { companyAnswerOf, companyOfAnswer } from '../../../src/lib/data-room/company-answer';
import { dataRoomCompanySchema } from '../../../src/lib/data-room/company';

const company = dataRoomCompanySchema.parse({
	profile: {
		brandName: { ko: '예시 회사', en: 'Sample' },
		representative: '이샘플',
		legalAttributes: { ko: { 사업자등록번호: '000-00-00000' }, en: { 'Business Registration Number': '000-00-00000' } },
		capital: { amount: 1000, currency: 'KRW' }
	},
	metrics: [{ metric: 'annualRevenue', period: '2026', amount: { amount: 1000, currency: 'KRW' }, basis: 'reported' }],
	records: [{ category: 'funding', title: 'Seed', attributes: { round: 'Seed', preMoney: { amount: 5000, currency: 'KRW' } } }],
	fieldNames: [{ kind: 'metric', field: 'annualRevenue', names: { ko: '연 매출' } }],
	activity: {
		today: '2026-10-01',
		attendance: { date: '2026-10-01', summary: { memberCount: 1, working: 1, done: 0, away: 0, notStarted: 0, needsCheckout: 0 }, teams: [] },
		board: { vocabulary: {}, counts: { in_progress: 2 }, tasks: [] },
		contributions: [],
		people: { p1: { name: '이샘플' } }
	}
});

describe('the company page a tool answers', () => {
	test('names what its keys were, so every object it answers is closed', () => {
		const answer = companyAnswerOf(company);

		expect(answer.profile.brandName).toEqual([{ language: 'ko', text: '예시 회사' }, { language: 'en', text: 'Sample' }]);
		expect(answer.records[0].attributes).toEqual([
			{ label: 'round', value: 'Seed' },
			{ label: 'preMoney', amount: { amount: 5000, currency: 'KRW' } }
		]);
		expect(answer.activity?.people).toEqual([{ key: 'p1', name: '이샘플' }]);
	});

	test('is read back as the company it was', () => {
		expect(companyOfAnswer(JSON.parse(JSON.stringify(companyAnswerOf(company))))).toEqual(company);
	});

	test('keeps an unwritten field unwritten', () => {
		const bare = dataRoomCompanySchema.parse({ profile: {}, metrics: [], records: [] });

		expect(JSON.parse(JSON.stringify(companyAnswerOf(bare)))).toEqual({ profile: {}, metrics: [], records: [] });
	});
});
