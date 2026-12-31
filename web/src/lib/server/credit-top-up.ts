import type { SupabaseClient } from '@supabase/supabase-js';
import type { CreditTopUp, CreditTopUpOffer, CreditTopUpSetting } from '$lib/company/billing-contract';
import { creditTopUpAmounts, isCreditTopUpCurrency } from '$lib/company/credit-top-up-amounts';
import type { Environment } from './agent-request';
import { creditsBoughtWith, subscriptionCurrencyOf } from './stripe-top-up';
import { topUpRatesOf } from './top-up-rates';

type SettingRow = { enabled: boolean; threshold_credits: number; amount: number };

type TopUpRow = { status: 'pending' | 'paid' | 'failed'; failure: string | null; created_at: string; settled_at: string | null };

type TopUpSale = Pick<CreditTopUp, 'currency' | 'offers'>;

export async function creditTopUpOf(environment: Environment, record: SupabaseClient, companyID: string): Promise<CreditTopUp> {
	const [setting, latestTopUp, sale] = await Promise.all([
		creditTopUpSettingOf(record, companyID),
		latestTopUpOf(record, companyID),
		topUpSaleOf(environment, record, companyID)
	]);
	return { setting, latestTopUp, ...sale };
}

export async function isATopUpTheCompanyMaySet(
	environment: Environment,
	record: SupabaseClient,
	companyID: string,
	asked: CreditTopUpSetting
): Promise<boolean> {
	if (!asked.enabled && (await creditTopUpSettingOf(record, companyID))?.amount === asked.amount) return true;
	const { offers } = await topUpSaleOf(environment, record, companyID);
	return offers.some((offer) => offer.amount === asked.amount);
}

async function creditTopUpSettingOf(record: SupabaseClient, companyID: string): Promise<CreditTopUpSetting | null> {
	const { data, error } = await record
		.from('company_credit_top_up_setting')
		.select('enabled, threshold_credits, amount')
		.eq('company_id', companyID)
		.maybeSingle<SettingRow>();
	if (error) throw new Error(`reading the top-up setting of company ${companyID}: ${error.message}`);
	return data ? { enabled: data.enabled, thresholdCredits: data.threshold_credits, amount: data.amount } : null;
}

async function latestTopUpOf(record: SupabaseClient, companyID: string): Promise<CreditTopUp['latestTopUp']> {
	const { data, error } = await record
		.from('company_credit_top_up')
		.select('status, failure, created_at, settled_at')
		.eq('company_id', companyID)
		.order('created_at', { ascending: false })
		.limit(1)
		.maybeSingle<TopUpRow>();
	if (error) throw new Error(`reading the latest top-up of company ${companyID}: ${error.message}`);
	return data ? { status: data.status, failure: data.failure, createdAt: data.created_at, settledAt: data.settled_at } : null;
}

async function topUpSaleOf(environment: Environment, record: SupabaseClient, companyID: string): Promise<TopUpSale> {
	const currency = await subscriptionCurrencyOfCompany(environment, record, companyID);
	return { currency, offers: offersIn(environment, currency) };
}

async function subscriptionCurrencyOfCompany(environment: Environment, record: SupabaseClient, companyID: string): Promise<string | null> {
	const { data, error } = await record
		.from('company')
		.select('stripe_subscription_id')
		.eq('id', companyID)
		.single<{ stripe_subscription_id: string | null }>();
	if (error) throw new Error(`reading the subscription of company ${companyID}: ${error.message}`);
	const secretKey = environment.STRIPE_SECRET_KEY ?? '';
	if (!data.stripe_subscription_id || !secretKey) return null;
	return subscriptionCurrencyOf(secretKey, data.stripe_subscription_id);
}

function offersIn(environment: Environment, currency: string | null): CreditTopUpOffer[] {
	const rates = topUpRatesOf(environment.STRIPE_TOP_UP_RATES);
	if (!rates || currency === null || !isCreditTopUpCurrency(currency)) return [];
	return creditTopUpAmounts[currency].flatMap((amount) => {
		const credits = creditsBoughtWith(rates, amount, currency);
		return credits === null ? [] : [{ amount, credits }];
	});
}
