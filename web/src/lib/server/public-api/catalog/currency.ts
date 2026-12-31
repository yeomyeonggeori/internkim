import { z } from 'zod';

import { CapabilityAnsweredBy, CapabilityEstimatedLatency, CapabilityModelVisibility, CapabilitySideEffect } from './protocol';
import type { CapabilityToolDefinition } from './definition';

const currencyCodeSchema = z.string().regex(/^[A-Z]{3}$/);

export const currencyListInputSchema = z.strictObject({});

export const currencyListResultSchema = z.strictObject({
  currencies: z.array(z.strictObject({
    code: z.string().describe('The three-letter code every amount of money names its currency with.'),
    name: z.string(),
  })),
});

export const currencyConversionGetInputSchema = z.strictObject({
  amount: z.number().min(0),
  from: currencyCodeSchema.describe('The currency the amount is in, as a three-letter code such as USD.'),
  to: currencyCodeSchema.describe('The currency to read it in, as a three-letter code.'),
});

export const currencyConversionGetResultSchema = z.strictObject({
  amount: z.strictObject({ amount: z.number(), currency: z.string() }).describe('Rounded to the smallest unit of its currency.'),
  rate: z.number().describe('How much of the second currency one unit of the first is worth.'),
  asOf: z.string().describe('The day the rate was published.'),
});

export const currencyToolDefinitions: CapabilityToolDefinition[] = [
  {
    name: 'currency_list',
    namespace: 'currency',
    answeredBy: CapabilityAnsweredBy.Record,
    privacyClass: 'public',
    policyResource: 'tool:currency_list',
    description: 'List every currency an amount can be recorded or converted in, by code and English name.',
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Low,
    modelVisibility: CapabilityModelVisibility.Hidden,
    inputSchema: currencyListInputSchema,
    result: { schema: currencyListResultSchema, effects: [] },
    sideEffect: CapabilitySideEffect.Read,
  },
  {
    name: 'currency_conversion_get',
    namespace: 'currency',
    answeredBy: CapabilityAnsweredBy.Record,
    privacyClass: 'public',
    policyResource: 'tool:currency_conversion_get',
    description: 'Get an amount in another currency at the latest published reference rate, with the rate and its day. It is the conversion the CRM screens show; a deal that is won keeps the amount it was settled at, which crm_opportunity_list answers.',
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Low,
    modelVisibility: CapabilityModelVisibility.Hidden,
    inputSchema: currencyConversionGetInputSchema,
    result: { schema: currencyConversionGetResultSchema, effects: [] },
    sideEffect: CapabilitySideEffect.Read,
  },
];

export type CurrencyListResult = z.infer<typeof currencyListResultSchema>;
export type CurrencyConversionGetInput = z.infer<typeof currencyConversionGetInputSchema>;
export type CurrencyConversionGetResult = z.infer<typeof currencyConversionGetResultSchema>;
