import { describe, expect, test } from 'bun:test';
import { sentenceWithMoneyRendered } from '../../../src/lib/server/interpretation/money-marks';

const wonPerDollar = { base: 'USD', quote: 'KRW', rate: 1380 };

describe('an amount the model marks is written out, and converted at the pinned rate', () => {
	test('an amount in one of the two currencies carries its conversion', () => {
		const rendered = sentenceWithMoneyRendered('The deposit is <money amount="2000000" currency="KRW"/>.', 'en', wonPerDollar);
		expect(rendered).toEqual({ sentence: 'The deposit is ₩2,000,000 (≈ $1,450).', conversions: [{ original: '₩2,000,000', converted: '$1,450' }] });
	});

	test('an amount in the base currency converts the other way', () => {
		const rendered = sentenceWithMoneyRendered('<money amount="10" currency="USD"/>', 'en', wonPerDollar);
		expect(rendered.conversions).toEqual([{ original: '$10', converted: '₩13,800' }]);
	});

	test('an amount in neither currency is only written out', () => {
		const rendered = sentenceWithMoneyRendered('<money amount="5" currency="EUR"/>', 'en', wonPerDollar);
		expect(rendered).toEqual({ sentence: '€5', conversions: [] });
	});

	test('a whole amount is written without cents, and an amount with cents keeps them', () => {
		expect(sentenceWithMoneyRendered('<money amount="200000" currency="USD"/>', 'ko', null).sentence).toBe('US$200,000');
		expect(sentenceWithMoneyRendered('<money amount="19.99" currency="USD"/>', 'en', null).sentence).toBe('$19.99');
	});

	test('without a pinned rate nothing is converted', () => {
		expect(sentenceWithMoneyRendered('<money amount="5" currency="USD"/>', 'en', null).conversions).toEqual([]);
	});
});
