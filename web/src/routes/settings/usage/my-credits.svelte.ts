import { getContext, setContext } from 'svelte';
import { companyCredits } from '$lib/company/credits';
import { readStoredMyCredits, storeMyCredits, type MyCreditUsage } from '$lib/company/my-credits-cache';

const myCreditsKey = Symbol('my-credits');

export class MyCredits {
	credits = $state<MyCreditUsage | null>(null);
	private storageScope = '';

	showStored = (scope: string): void => {
		this.storageScope = scope;
		this.credits = readStoredMyCredits(scope);
	};

	load = async (): Promise<void> => {
		const loaded = await companyCredits().catch(() => null);
		if (!loaded) return;
		this.credits = loaded;
		storeMyCredits(this.storageScope, loaded);
	};
}

export function provideMyCredits(): MyCredits {
	return setContext(myCreditsKey, new MyCredits());
}

export function myCredits(): MyCredits {
	return getContext<MyCredits>(myCreditsKey);
}
