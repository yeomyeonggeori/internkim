import type { CompanyInvoice } from '$lib/company/invoice-contract';
import { formatMoney, fractionDigitsOf } from '$lib/money';

export function creditCount(credits: number, locale: string): string {
	return credits.toLocaleString(locale);
}

export function billingDay(isoDate: string | null, locale: string): string {
	if (!isoDate) return '';
	return new Date(isoDate).toLocaleDateString(locale, { month: 'long', day: 'numeric' });
}

const storageUnits = ['byte', 'kilobyte', 'megabyte', 'gigabyte', 'terabyte'] as const;

export function storageSize(bytes: number, locale: string): string {
	const exponent = Math.min(storageUnits.length - 1, Math.max(1, Math.floor(Math.log10(Math.max(bytes, 1)) / 3)));
	const size = bytes / 1000 ** exponent;
	return new Intl.NumberFormat(locale, { style: 'unit', unit: storageUnits[exponent], unitDisplay: 'short', maximumFractionDigits: size < 10 ? 1 : 0 }).format(size);
}

export function storageDay(isoDate: string, locale: string): string {
	if (!isoDate) return '';
	return new Date(isoDate).toLocaleDateString(locale, { year: 'numeric', month: 'long', day: 'numeric' });
}

export function filled(template: string, values: Record<string, string>): string {
	return Object.entries(values).reduce((text, [name, value]) => text.replaceAll(`{${name}}`, value), template);
}

export function invoiceDay(isoDate: string, locale: string): string {
	return new Date(isoDate).toLocaleDateString(locale, { year: 'numeric', month: 'short', day: 'numeric' });
}

export function invoiceAmount(invoice: Pick<CompanyInvoice, 'amount' | 'currency'>, locale: string): string {
	const currency = invoice.currency.toUpperCase();
	return formatMoney({ amount: invoice.amount / 10 ** fractionDigitsOf(currency), currency }, locale);
}
