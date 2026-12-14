import type { CompanyCredits } from '$lib/company/credits';
import { isSubscriptionPaying } from '$lib/company/credits-contract';

export function isTheKeyPayingDuringASubscription(credits: CompanyCredits): boolean {
	return credits.paidBy === 'company_key' && isSubscriptionPaying(credits.subscriptionStatus);
}
