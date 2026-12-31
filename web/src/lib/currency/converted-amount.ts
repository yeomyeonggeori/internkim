import { answeredWithin } from '$lib/answered-within';
import { invokeTool } from '$lib/public-api-call';
import { isSupabaseConfigured } from '$lib/supabase';
import type { Money } from '$lib/money';

export type ConvertedAmount = { amount: Money; rate: number; asOf: string };

const providerPatienceInMilliseconds = 8000;

export function loadConvertedAmount(money: Money, to: string): Promise<ConvertedAmount | null> {
	return convertedBy(money, to, () =>
		invokeTool<ConvertedAmount>('currency_conversion_get', { amount: money.amount, from: money.currency, to })
	);
}

export function loadConvertedAmountForAnyone(money: Money, to: string): Promise<ConvertedAmount | null> {
	return convertedBy(money, to, async () => {
		const asked = new URLSearchParams({ amount: String(money.amount), from: money.currency, to });
		const response = await fetch(`/api/currencies/conversion?${asked}`);
		return response.ok ? response.json() : null;
	});
}

async function convertedBy(
	money: Money,
	to: string,
	read: () => Promise<ConvertedAmount | null>
): Promise<ConvertedAmount | null> {
	if (!isSupabaseConfigured()) return null;
	if (!to || money.currency === to) return null;
	if (!Number.isFinite(money.amount) || money.amount <= 0) return null;
	try {
		return await answeredWithin(providerPatienceInMilliseconds, read());
	} catch {
		return null;
	}
}
