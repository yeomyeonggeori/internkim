import { createInFlightPreload, createPersistentCache } from '$lib/cache/persistent-cache';
import { registerSignOutCleanup } from '$lib/sign-out-cleanup';
import type { OrgGroup, UserRecord } from '$lib/organization/types';
import type { CurrencyCatalogue } from '$lib/currency/currency-catalogue';
import { CRMAnswers } from './crm-answers';
import type { CRMDataResponse } from './crm-api-types';

export type CRMDataSnapshot = {
	email: string;
	data: CRMDataResponse;
	currencyCatalogue: CurrencyCatalogue;
	companyBaseCurrency: string;
	people: UserRecord[];
	groups: OrgGroup[];
	isDirectoryReady: boolean;
};

const snapshots = createPersistentCache<CRMDataSnapshot>({
	storagePrefix: 'internkim.crm.snapshot.v1.',
	maxEntries: 2,
	ttlMs: 24 * 60 * 60 * 1000,
	clearOnSignOut: false,
	validate(raw): CRMDataSnapshot | null {
		if (!raw || typeof raw !== 'object') return null;
		const snapshot = raw as Partial<CRMDataSnapshot>;
		if (
			typeof snapshot.email !== 'string' ||
			!snapshot.data ||
			!Array.isArray(snapshot.data.organizations) ||
			!Array.isArray(snapshot.currencyCatalogue) ||
			typeof snapshot.companyBaseCurrency !== 'string'
		) {
			return null;
		}
		return snapshot as CRMDataSnapshot;
	}
});

const roles = createPersistentCache<boolean>({
	storagePrefix: 'internkim.crm.role.v1.',
	maxEntries: 4,
	ttlMs: 24 * 60 * 60 * 1000,
	clearOnSignOut: false,
	validate: (raw) => (typeof raw === 'boolean' ? raw : null)
});

type CRMPreload = { answers: CRMAnswers; snapshot: Promise<CRMDataSnapshot | null> };

const inFlightPreload = createInFlightPreload<CRMDataSnapshot | null>({ clearOnSignOut: false });
const preloadAnswers = new Map<string, CRMAnswers>();

export function startCRMPreload(email: string, read: (answers: CRMAnswers) => Promise<CRMDataSnapshot | null>): void {
	void inFlightPreload.start(email, () => {
		const answers = new CRMAnswers();
		preloadAnswers.set(email, answers);
		return read(answers).finally(() => preloadAnswers.delete(email));
	});
}

export function currentCRMPreload(email: string): CRMPreload | undefined {
	const snapshot = inFlightPreload.current(email);
	const answers = preloadAnswers.get(email);
	return snapshot && answers ? { answers, snapshot } : undefined;
}

export function rememberedCRMData(email: string): CRMDataSnapshot | undefined {
	return snapshots.get(email);
}

export function rememberCRMData(snapshot: CRMDataSnapshot): void {
	snapshots.set(snapshot.email, snapshot);
}

export function rememberedCRMRole(email: string): boolean | undefined {
	return roles.get(email);
}

export function rememberCRMRole(email: string, isAdmin: boolean): void {
	roles.set(email, isAdmin);
}

export function forgetCRMData(): void {
	snapshots.clear();
	roles.clear();
	inFlightPreload.invalidate();
	preloadAnswers.clear();
}

registerSignOutCleanup(forgetCRMData);
