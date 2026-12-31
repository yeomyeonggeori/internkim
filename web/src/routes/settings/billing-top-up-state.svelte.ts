import type { CreditTopUpSetting } from '$lib/company/billing-contract';
import { saveCreditTopUpSetting } from '$lib/company/credits';
import { userFacingFailure } from '$lib/user-facing-failure';
import { toast } from 'svelte-sonner';
import type { billingText } from './billing-text';
import { creditTopUpRead } from './settings-reads';

type TopUpText = Pick<(typeof billingText)['ko'], 'saved' | 'saveFailed'>;

export class BillingTopUpState {
	isFresh = $state(false);
	hasLoadFailed = $state(false);
	isSaving = $state(false);

	readonly isUnread = $derived(creditTopUpRead.value === undefined);
	readonly saved = $derived(creditTopUpRead.value?.setting ?? null);
	readonly currency = $derived(creditTopUpRead.value?.currency ?? null);
	readonly offers = $derived(creditTopUpRead.value?.offers ?? []);

	private readonly text: TopUpText;

	constructor(text: TopUpText) {
		this.text = text;
	}

	async load(): Promise<void> {
		try {
			await creditTopUpRead.read();
			this.isFresh = true;
		} catch (failure) {
			console.warn('the automatic top-up setting could not be read', failure);
			this.hasLoadFailed = true;
		}
	}

	async save(setting: CreditTopUpSetting): Promise<boolean> {
		this.isSaving = true;
		try {
			await saveCreditTopUpSetting(setting);
			if (creditTopUpRead.value) creditTopUpRead.remember({ ...creditTopUpRead.value, setting });
			toast.success(this.text.saved);
			return true;
		} catch (error) {
			toast.error(userFacingFailure('settings billing top up dialog request failed', error, { failed: this.text.saveFailed }));
			return false;
		} finally {
			this.isSaving = false;
		}
	}
}
