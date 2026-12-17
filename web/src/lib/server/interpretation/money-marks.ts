import type { CurrencyConversion } from '$lib/interpretation/interpretation';

export type PinnedExchangeRate = { base: string; quote: string; rate: number };

export type TranslatedSentence = { sentence: string; conversions: CurrencyConversion[] };

export const moneyMarkInstruction =
	'Write every amount of money as <money amount="AMOUNT" currency="CODE"/> in place of the number and its currency word, where AMOUNT is the whole number in digits with a dot for decimals (천만 원 is 10000000, $2.5k is 2500) and CODE is its ISO 4217 code.';

const moneyMark = /<money\s+amount="(\d+(?:\.\d+)?)"\s+currency="([A-Z]{3})"\s*\/>/g;
const convertedSignificantDigits = 3;

export function sentenceWithMoneyRendered(line: string, language: string, exchangeRate: PinnedExchangeRate | null): TranslatedSentence {
	const conversions: CurrencyConversion[] = [];
	const sentence = line.replace(moneyMark, (_mark, amount: string, currency: string) => {
		const original = formattedMoney(Number(amount), currency, language);
		const converted = convertedMoney(Number(amount), currency, exchangeRate, language);
		if (converted === null) return original;
		conversions.push({ original, converted });
		return `${original} (≈ ${converted})`;
	});
	return { sentence, conversions };
}

function convertedMoney(amount: number, currency: string, exchangeRate: PinnedExchangeRate | null, language: string): string | null {
	if (exchangeRate === null || exchangeRate.base === exchangeRate.quote) return null;
	if (currency === exchangeRate.base) return formattedMoney(amount * exchangeRate.rate, exchangeRate.quote, language, convertedSignificantDigits);
	if (currency === exchangeRate.quote) return formattedMoney(amount / exchangeRate.rate, exchangeRate.base, language, convertedSignificantDigits);
	return null;
}

function formattedMoney(amount: number, currency: string, language: string, significantDigits?: number): string {
	const rounding = significantDigits === undefined ? wholeAmountRoundingOf(amount) : { maximumSignificantDigits: significantDigits };
	return new Intl.NumberFormat(language, { style: 'currency', currency, ...rounding }).format(amount);
}

function wholeAmountRoundingOf(amount: number): Intl.NumberFormatOptions {
	return Number.isInteger(amount) ? { minimumFractionDigits: 0, maximumFractionDigits: 0 } : {};
}
