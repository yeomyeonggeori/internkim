import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { invoicesOfCustomer } from '../../../src/lib/server/stripe-invoices';

type StripeCharge = { payment_intent: string | null; amount_refunded: number };

const firstPage = { limit: 24 };

let realFetch: typeof globalThis.fetch;

beforeEach(() => {
	realFetch = globalThis.fetch;
});

afterEach(() => {
	globalThis.fetch = realFetch;
});

function paidInvoice(id: string, paymentIntent: string, amountPaid: number): Record<string, unknown> {
	return {
		id,
		created: 1794000000,
		status: 'paid',
		total: amountPaid,
		amount_paid: amountPaid,
		currency: 'krw',
		description: null,
		hosted_invoice_url: `https://invoice.stripe.example.test/${id}`,
		lines: { data: [{ description: '2 × InternKim seat' }] },
		payments: { data: [{ payment: { payment_intent: paymentIntent } }] }
	};
}

function stripeAnswers(invoices: unknown[], charges: StripeCharge[]): void {
	const answer = async (input: Parameters<typeof fetch>[0]): Promise<Response> => {
		const path = new URL(String(input)).pathname;
		const kept = charges.map((charge, position) => ({ id: `ch_${position}`, created: 1794000000, ...charge }));
		return Response.json({ data: path.endsWith('/charges') ? kept : invoices, has_more: false });
	};
	globalThis.fetch = Object.assign(answer, { preconnect: realFetch.preconnect });
}

type Paged = { id: string; created: number };

function stripePagesOf(invoices: Paged[], charges: Paged[]): string[] {
	const asked: string[] = [];
	const answer = async (input: Parameters<typeof fetch>[0]): Promise<Response> => {
		const address = new URL(String(input));
		const listed = address.pathname.endsWith('/charges') ? charges : invoices;
		const after = address.searchParams.get('starting_after');
		const start = after ? listed.findIndex((item) => item.id === after) + 1 : 0;
		const end = start + Number(address.searchParams.get('limit'));
		asked.push(`${address.pathname.split('/').at(-1)} after ${after ?? 'nothing'}`);
		return Response.json({ data: listed.slice(start, end), has_more: end < listed.length });
	};
	globalThis.fetch = Object.assign(answer, { preconnect: realFetch.preconnect });
	return asked;
}

describe('the invoices a company is shown', () => {
	test('a payment that was declined and then went through still shows its refund', async () => {
		stripeAnswers(
			[paidInvoice('in_retried', 'pi_retried', 40000)],
			[
				{ payment_intent: 'pi_retried', amount_refunded: 40000 },
				{ payment_intent: 'pi_retried', amount_refunded: 0 }
			]
		);
		const { invoices: [invoice] } = await invoicesOfCustomer('sk_test_unused', 'cus_sample', firstPage);
		expect(invoice.status).toBe('refunded');
	});

	test('a part of the payment given back is a partial refund, and none is a paid invoice', async () => {
		stripeAnswers(
			[paidInvoice('in_part', 'pi_part', 40000), paidInvoice('in_kept', 'pi_kept', 20000)],
			[
				{ payment_intent: 'pi_part', amount_refunded: 15000 },
				{ payment_intent: 'pi_kept', amount_refunded: 0 }
			]
		);
		const { invoices } = await invoicesOfCustomer('sk_test_unused', 'cus_sample', firstPage);
		expect(invoices.map((invoice) => invoice.status)).toEqual(['partially_refunded', 'paid']);
		expect(invoices[0]).toMatchObject({ amount: 40000, currency: 'krw', description: '2 × InternKim seat' });
	});

	test('a draft is left out and an unpaid invoice asks for its whole total', async () => {
		const open = { ...paidInvoice('in_open', 'pi_open', 0), status: 'open', total: 30000 };
		const draft = { ...paidInvoice('in_draft', 'pi_draft', 0), status: 'draft', total: 30000 };
		stripeAnswers([open, draft], []);
		const { invoices } = await invoicesOfCustomer('sk_test_unused', 'cus_sample', firstPage);
		expect(invoices).toHaveLength(1);
		expect(invoices[0]).toMatchObject({ id: 'in_open', status: 'open', amount: 30000 });
	});

	test('the page after the last invoice of one goes on where it ended', async () => {
		const paid = ['in_3', 'in_2', 'in_1'].map((id) => ({ ...paidInvoice(id, `pi_${id}`, 10000), id, created: 1794000000 }));
		stripePagesOf(paid, []);

		const first = await invoicesOfCustomer('sk_test_unused', 'cus_sample', { limit: 2 });
		expect(first.invoices.map((invoice) => invoice.id)).toEqual(['in_3', 'in_2']);
		expect(first.lastInvoiceID).toBe('in_2');

		const second = await invoicesOfCustomer('sk_test_unused', 'cus_sample', { limit: 2, startingAfter: first.lastInvoiceID });
		expect(second.invoices.map((invoice) => invoice.id)).toEqual(['in_1']);
		expect(second.lastInvoiceID).toBeUndefined();
	});

	test('an invoice older than the newest hundred charges still shows its refund, and none older is asked for', async () => {
		const old = { ...paidInvoice('in_old', 'pi_old', 40000), id: 'in_old', created: 1000 };
		const newer = Array.from({ length: 100 }, (_, position) => ({
			id: `ch_new_${position}`,
			created: 5000 - position,
			payment_intent: `pi_new_${position}`,
			amount_refunded: 0
		}));
		const older = Array.from({ length: 150 }, (_, position) => ({
			id: `ch_old_${position}`,
			created: 1000 - position,
			payment_intent: position === 0 ? 'pi_old' : null,
			amount_refunded: position === 0 ? 40000 : 0
		}));
		const asked = stripePagesOf([old], [...newer, ...older]);

		const { invoices } = await invoicesOfCustomer('sk_test_unused', 'cus_sample', firstPage);
		expect(invoices[0].status).toBe('refunded');
		expect(asked.filter((request) => request.startsWith('charges'))).toEqual(['charges after nothing', 'charges after ch_new_99']);
	});
});
