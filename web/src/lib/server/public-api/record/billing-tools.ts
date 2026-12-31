import type { SupabaseClient } from '@supabase/supabase-js';
import type { CompanyInvoicePage, CreditTopUp } from '$lib/company/billing-contract';
import { creditTopUpOf } from '$lib/server/credit-top-up';
import { StripeRefusal } from '$lib/server/stripe-api';
import { invoicesOfCustomer } from '$lib/server/stripe-invoices';
import { unbilledSeatChargesOf } from '$lib/server/stripe-unbilled-seats';
import type { CompanyInvoiceListInput } from '../catalog/billing';
import { listPageSize } from '../catalog/list-page';
import { InputRefused, refusalOfPostgresError, ServiceUnanswered } from '../refusal';
import { refuseUnlessAWorkingAdministratorAsks } from './administrator';
import type { RecordContext, ToolPlace } from './company';

const stripeInvoiceID = /^in_[A-Za-z0-9]+$/;

const neverBilled: CompanyInvoicePage = { invoices: [], unbilledSeats: { amount: 0, currency: null } };

export async function companyInvoiceList(
	context: RecordContext,
	input: CompanyInvoiceListInput,
	place: ToolPlace
): Promise<CompanyInvoicePage> {
	await refuseUnlessAWorkingAdministratorAsks(context, 'reads the invoices');
	if (input.cursor !== undefined && !stripeInvoiceID.test(input.cursor)) {
		throw new InputRefused('cursor is not one a company_invoice_list result gave; omit it to start from the first page');
	}
	const customerID = await stripeCustomerOf(context.accountDirectory, context.companyID);
	if (!customerID) return neverBilled;
	const secretKey = place.environment.STRIPE_SECRET_KEY ?? '';
	if (!secretKey) throw new ServiceUnanswered('Stripe billing is not configured');
	return askingStripe(async () => {
		const [page, unbilledSeats] = await Promise.all([
			invoicesOfCustomer(secretKey, customerID, { limit: input.limit ?? listPageSize, startingAfter: input.cursor }),
			input.cursor === undefined ? unbilledSeatsOf(secretKey, customerID) : undefined
		]);
		return {
			invoices: page.invoices,
			...(unbilledSeats ? { unbilledSeats } : {}),
			...(page.lastInvoiceID ? { nextCursor: page.lastInvoiceID } : {})
		};
	});
}

export async function companyTopUpGet(context: RecordContext, place: ToolPlace): Promise<CreditTopUp> {
	await refuseUnlessAWorkingAdministratorAsks(context, 'reads the credit top-up');
	return askingStripe(() => creditTopUpOf(place.environment, context.accountDirectory, context.companyID));
}

async function unbilledSeatsOf(secretKey: string, customerID: string): Promise<CompanyInvoicePage['unbilledSeats']> {
	const { amount, currency } = await unbilledSeatChargesOf(secretKey, customerID);
	return { amount, currency };
}

async function askingStripe<Answer>(asking: () => Promise<Answer>): Promise<Answer> {
	try {
		return await asking();
	} catch (failure) {
		if (failure instanceof StripeRefusal) throw new ServiceUnanswered(`Stripe answered ${failure.status} about the company's billing`);
		throw failure;
	}
}

async function stripeCustomerOf(record: SupabaseClient, companyID: string): Promise<string | null> {
	const { data, error } = await record
		.from('company')
		.select('stripe_customer_id')
		.eq('id', companyID)
		.single<{ stripe_customer_id: string | null }>();
	if (error) throw refusalOfPostgresError(error);
	return data.stripe_customer_id;
}
