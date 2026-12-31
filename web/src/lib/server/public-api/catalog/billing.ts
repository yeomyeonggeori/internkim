import { z } from 'zod';

import { companyInvoicePageSchema, creditTopUpSchema } from '$lib/company/billing-contract';
import {
  CapabilityAnsweredBy,
  CapabilityEstimatedLatency,
  CapabilityModelVisibility,
  CapabilitySideEffect,
} from './protocol';
import type { CapabilityToolDefinition } from './definition';
import { listCursorSchema, listLimitSchema } from './list-page';

export const companyInvoiceListInputSchema = z.strictObject({
  limit: listLimitSchema('invoices').optional(),
  cursor: listCursorSchema('company_invoice_list').optional(),
});

export const companyTopUpGetInputSchema = z.strictObject({});

const amountsAreInTheSmallestUnit = "Every amount is in the currency's smallest unit: won for krw, cents for usd.";

export const billingToolDefinitions: CapabilityToolDefinition[] = [
  {
    name: 'company_invoice_list',
    namespace: 'company',
    answeredBy: CapabilityAnsweredBy.Record,
    privacyClass: 'workspace_company',
    policyResource: 'tool:company_invoice_list',
    description: `List what the company was billed, newest invoice first: the date, what it was for, the amount, whether it was paid or refunded, and the address of its receipt. The first page also says what seats added since the last invoice have cost and are not billed yet. ${amountsAreInTheSmallestUnit} Only an administrator reads it. A subscription bought in an app store is billed by that store and has no invoice here.`,
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Medium,
    modelVisibility: CapabilityModelVisibility.Hidden,
    inputSchema: companyInvoiceListInputSchema,
    result: { schema: companyInvoicePageSchema, effects: [] },
    sideEffect: CapabilitySideEffect.Read,
  },
  {
    name: 'company_top_up_get',
    namespace: 'company',
    answeredBy: CapabilityAnsweredBy.Record,
    privacyClass: 'workspace_company',
    policyResource: 'tool:company_top_up_get',
    description: `Read the company's automatic credit top-up: whether it is on, how few credits set it off, what it charges the saved card, the amounts it may be set to, and how the latest one went. ${amountsAreInTheSmallestUnit} Only an administrator reads it, and only in the app's billing settings is it changed, since that agrees to later charges.`,
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Medium,
    modelVisibility: CapabilityModelVisibility.Hidden,
    inputSchema: companyTopUpGetInputSchema,
    result: { schema: creditTopUpSchema, effects: [] },
    sideEffect: CapabilitySideEffect.Read,
  },
];

export type CompanyInvoiceListInput = z.infer<typeof companyInvoiceListInputSchema>;
