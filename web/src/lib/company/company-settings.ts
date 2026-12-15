import { createTTLFetchMemo } from '$lib/cache/scoped-cache';
import { companySlugOf } from '$lib/company-path';
import type { ModelDataPolicy } from '$lib/model-data-policy';
import { invokeTool } from '$lib/public-api-call';
import { registerSignOutCleanup } from '$lib/sign-out-cleanup';

export type CompanyWorkLocation = { name: string; color: string | null };

export type CompanySettings = {
	name: string;
	country: string;
	locale: string;
	timeZone: string;
	currencyCode: string;
	workLocations: CompanyWorkLocation[];
	leaveDays: number | null;
	refusesTraining: boolean;
	zeroDataRetention: boolean;
	profileImageURL: string | null;
};

export type CompanySettingsChange = {
	name?: string;
	locale?: string;
	timeZone?: string;
	currencyCode?: string;
	workLocations?: { name: string; color?: string }[];
	leaveDays?: number;
	creditUsageLimit?: number;
	refusesTraining?: boolean;
	zeroDataRetention?: boolean;
	profileImage?: string;
};

const timeZoneCacheTTLMs = 5 * 60 * 1000;

export function activeCompanyScope(): string {
	if (typeof window === 'undefined') return '';
	const pathname = typeof window.location?.pathname === 'string' ? window.location.pathname : '';
	const slug = companySlugOf(pathname);
	const origin = typeof window.location?.origin === 'string' ? window.location.origin : '';
	return slug ? `${origin}/${slug}` : origin || 'default';
}

const timeZoneMemo = createTTLFetchMemo<string>({
	ttlMs: timeZoneCacheTTLMs,
	maxScopes: 4
});
let timeZoneGeneration = 0;

function rememberTimeZone(scope: string, timeZone: string, generation: number): void {
	if (!scope || !timeZone || generation !== timeZoneGeneration || scope !== activeCompanyScope()) return;
	timeZoneMemo.prime(scope, timeZone);
}

export function invalidateCompanyTimeZoneCache(): void {
	timeZoneGeneration += 1;
	timeZoneMemo.invalidate();
}

registerSignOutCleanup(() => {
	timeZoneGeneration += 1;
});

export async function companySettings(): Promise<CompanySettings> {
	const scope = activeCompanyScope();
	const generation = timeZoneGeneration;
	const settings = await invokeTool<CompanySettings>('company_settings_get', {});
	rememberTimeZone(scope, settings.timeZone, generation);
	return settings;
}

export async function saveCompanySettings(change: CompanySettingsChange): Promise<CompanySettings> {
	const scope = activeCompanyScope();
	timeZoneGeneration += 1;
	timeZoneMemo.invalidate(scope || undefined);
	const generation = timeZoneGeneration;
	const saved = await invokeTool<CompanySettings>('company_settings_update', change);
	rememberTimeZone(scope, saved.timeZone, generation);
	return saved;
}

export async function companyModelDataPolicy(): Promise<ModelDataPolicy> {
	const settings = await invokeTool<CompanySettings>('company_settings_get', { includeProfileImage: false });
	return { refusesTraining: settings.refusesTraining, zeroDataRetention: settings.zeroDataRetention };
}

export async function companyTimeZone(): Promise<string> {
	const scope = activeCompanyScope();
	return timeZoneMemo.getOrLoad(scope, async () => {
		const settings = await invokeTool<CompanySettings>('company_settings_get', { includeProfileImage: false });
		return settings.timeZone;
	});
}
