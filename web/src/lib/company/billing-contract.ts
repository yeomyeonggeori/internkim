import { z } from 'zod';
import { companyInvoiceSchema } from './invoice-contract';

export const unbilledSeatsSchema = z.strictObject({
	amount: z.number().int(),
	currency: z.string().nullable()
});

export type UnbilledSeatCharges = z.infer<typeof unbilledSeatsSchema>;

export const companyInvoicePageSchema = z.strictObject({
	invoices: z.array(companyInvoiceSchema),
	unbilledSeats: unbilledSeatsSchema
		.describe('What seats added in the middle of a period have cost so far, which the next invoice carries. Only on the first page.')
		.optional(),
	nextCursor: z.string().describe('Cursor for the next page, of older invoices. Absent when no more remain.').optional()
});

export type CompanyInvoicePage = z.infer<typeof companyInvoicePageSchema>;

export const creditTopUpSettingSchema = z.strictObject({
	enabled: z.boolean(),
	thresholdCredits: z.number().int().positive().describe('A top-up is charged when the company has fewer credits left than this.'),
	amount: z.number().int().positive().describe('What one top-up charges the saved card.')
});

export type CreditTopUpSetting = z.infer<typeof creditTopUpSettingSchema>;

export const creditTopUpOfferSchema = z.strictObject({ amount: z.number().int(), credits: z.number().int() });

export type CreditTopUpOffer = z.infer<typeof creditTopUpOfferSchema>;

export const creditTopUpSchema = z.strictObject({
	setting: creditTopUpSettingSchema.nullable().describe('Null when an administrator never set one, which means no top-up is charged.'),
	currency: z.string().nullable().describe('The currency of the subscription. Null when the company holds none that is billed by card.'),
	offers: z.array(creditTopUpOfferSchema).describe('The amounts a top-up may charge, and the credits each buys. Empty when none is sold in this currency.'),
	latestTopUp: z
		.strictObject({
			status: z.enum(['pending', 'paid', 'failed']),
			failure: z.string().nullable(),
			createdAt: z.string(),
			settledAt: z.string().nullable()
		})
		.nullable()
});

export type CreditTopUp = z.infer<typeof creditTopUpSchema>;
