export const creditTopUpAmounts = {
	krw: [10000, 30000, 50000, 100000],
	usd: [1000, 3000, 5000, 10000]
} as const;

export type CreditTopUpCurrency = keyof typeof creditTopUpAmounts;

export function isCreditTopUpCurrency(currency: string): currency is CreditTopUpCurrency {
	return Object.hasOwn(creditTopUpAmounts, currency);
}
