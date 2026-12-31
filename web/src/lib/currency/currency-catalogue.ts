import { answeredWithin } from '$lib/answered-within';
import { invokeTool } from '$lib/public-api-call';
import { isSupabaseConfigured } from '$lib/supabase';

export type CurrencyCatalogueEntry = {
	code: string;
	name: string;
};

export type CurrencyCatalogue = CurrencyCatalogueEntry[];

export const interimCurrencyCatalogue: CurrencyCatalogue = [
	{ code: 'KRW', name: 'Korean Won' },
	{ code: 'USD', name: 'US Dollar' },
	{ code: 'JPY', name: 'Japanese Yen' },
	{ code: 'EUR', name: 'Euro' }
];

export function findCurrencyCatalogueEntry(
	catalogue: CurrencyCatalogue,
	currency: string
): CurrencyCatalogueEntry | undefined {
	return catalogue.find((entry) => entry.code === currency);
}

const providerPatienceInMilliseconds = 5000;

export async function loadCurrencyCatalogue(): Promise<CurrencyCatalogue> {
	if (!isSupabaseConfigured()) return interimCurrencyCatalogue;
	try {
		const { currencies } = await answeredWithin(
			providerPatienceInMilliseconds,
			invokeTool<{ currencies: CurrencyCatalogue }>('currency_list', {})
		);
		return currencies.length > 0 ? currencies : interimCurrencyCatalogue;
	} catch {
		return interimCurrencyCatalogue;
	}
}
