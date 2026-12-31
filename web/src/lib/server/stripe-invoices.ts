import { z } from 'zod';
import { askStripe } from './stripe-api';
import type { CompanyInvoice } from '$lib/company/invoice-contract';

const chargesAsked = 100;

const stripeInvoice = z.object({
	id: z.string(),
	created: z.number().int(),
	status: z.string().nullable(),
	total: z.number().int(),
	amount_paid: z.number().int(),
	currency: z.string(),
	description: z.string().nullable().optional(),
	hosted_invoice_url: z.string().nullable().optional(),
	lines: z.object({ data: z.array(z.object({ description: z.string().nullable().optional() })) }),
	payments: z
		.object({ data: z.array(z.object({ payment: z.object({ payment_intent: z.string().nullable().optional() }) })) })
		.optional()
});

const stripeInvoices = z.object({ data: z.array(stripeInvoice), has_more: z.boolean() });

const stripeCharge = z.object({
	id: z.string(),
	created: z.number().int(),
	payment_intent: z.string().nullable(),
	amount_refunded: z.number().int()
});

type StripeCharge = z.infer<typeof stripeCharge>;

const stripeCharges = z.object({ data: z.array(stripeCharge), has_more: z.boolean() });

export type InvoicePageAsked = { limit: number; startingAfter?: string };

export type InvoicePage = { invoices: CompanyInvoice[]; lastInvoiceID?: string };

export async function invoicesOfCustomer(secretKey: string, customerID: string, asked: InvoicePageAsked): Promise<InvoicePage> {
	const query = new URLSearchParams({ customer: customerID, limit: String(asked.limit), 'expand[]': 'data.payments' });
	if (asked.startingAfter) query.set('starting_after', asked.startingAfter);
	const [page, newestCharges] = await Promise.all([
		askStripe(secretKey, 'GET', `/invoices?${query}`).then((body) => stripeInvoices.parse(body)),
		chargesOfCustomer(secretKey, customerID)
	]);
	const oldest = page.data.at(-1);
	if (!oldest) return { invoices: [] };
	const refundedByPayment = refundsByPayment(await chargesBackTo(secretKey, customerID, oldest.created, newestCharges));
	return {
		invoices: page.data
			.filter((invoice) => invoice.status !== 'draft')
			.map((invoice) => companyInvoiceOf(invoice, refundedByPayment)),
		...(page.has_more ? { lastInvoiceID: oldest.id } : {})
	};
}

async function chargesOfCustomer(secretKey: string, customerID: string, startingAfter?: string): Promise<z.infer<typeof stripeCharges>> {
	const query = new URLSearchParams({ customer: customerID, limit: String(chargesAsked) });
	if (startingAfter) query.set('starting_after', startingAfter);
	return stripeCharges.parse(await askStripe(secretKey, 'GET', `/charges?${query}`));
}

async function chargesBackTo(
	secretKey: string,
	customerID: string,
	oldestCreated: number,
	newest: z.infer<typeof stripeCharges>
): Promise<StripeCharge[]> {
	const charges = [...newest.data];
	let page = newest;
	while (page.has_more) {
		const last = page.data.at(-1);
		if (!last || last.created < oldestCreated) break;
		page = await chargesOfCustomer(secretKey, customerID, last.id);
		charges.push(...page.data);
	}
	return charges;
}

function refundsByPayment(charges: StripeCharge[]): Map<string, number> {
	const refunded = new Map<string, number>();
	for (const charge of charges) {
		if (!charge.payment_intent) continue;
		refunded.set(charge.payment_intent, (refunded.get(charge.payment_intent) ?? 0) + charge.amount_refunded);
	}
	return refunded;
}

function companyInvoiceOf(invoice: z.infer<typeof stripeInvoice>, refundedByPayment: Map<string, number>): CompanyInvoice {
	const refunded = (invoice.payments?.data ?? []).reduce(
		(sum, { payment }) => sum + (payment.payment_intent ? (refundedByPayment.get(payment.payment_intent) ?? 0) : 0),
		0
	);
	return {
		id: invoice.id,
		issuedAt: new Date(invoice.created * 1000).toISOString(),
		description: invoice.description || invoice.lines.data[0]?.description || '',
		amount: invoice.status === 'paid' ? invoice.amount_paid : invoice.total,
		currency: invoice.currency,
		status: statusOf(invoice.status, refunded, invoice.amount_paid),
		receiptURL: invoice.hosted_invoice_url ?? null
	};
}

function statusOf(stripeStatus: string | null, refunded: number, paid: number): CompanyInvoice['status'] {
	if (stripeStatus === 'paid' && refunded > 0) return refunded >= paid ? 'refunded' : 'partially_refunded';
	if (stripeStatus === 'paid') return 'paid';
	if (stripeStatus === 'void' || stripeStatus === 'uncollectible') return 'void';
	return 'open';
}
