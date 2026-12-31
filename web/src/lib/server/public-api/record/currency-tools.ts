import { convertedAmount } from '$lib/server/converted-amount';
import type { ExchangeRateProvider } from '$lib/server/exchange-rates';
import type { CurrencyConversionGetInput, CurrencyConversionGetResult, CurrencyListResult } from '../catalog/currency';
import { InputRefused, ServiceUnanswered } from '../refusal';

export async function currencyList(rates: ExchangeRateProvider): Promise<CurrencyListResult> {
	return { currencies: await supportedCurrencies(rates) };
}

export async function currencyConversionGet(
	rates: ExchangeRateProvider,
	{ amount, from, to }: CurrencyConversionGetInput
): Promise<CurrencyConversionGetResult> {
	const known = new Set((await supportedCurrencies(rates)).map((currency) => currency.code));
	const unknown = [from, to].find((code) => !known.has(code));
	if (unknown) throw new InputRefused(`no rate is published for ${unknown}; currency_list answers the currencies there are`);
	return convertedAmount(rates, { amount, currency: from }, to).catch(asUnavailable);
}

function supportedCurrencies(rates: ExchangeRateProvider) {
	return rates.supportedCurrencies().catch(asUnavailable);
}

function asUnavailable(failure: unknown): never {
	console.warn('currency.rates_unanswered', { failure });
	throw new ServiceUnanswered('the source of exchange rates did not answer', 'exchange_rates_unavailable');
}
