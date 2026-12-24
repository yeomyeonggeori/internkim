import { saveCompanyBaseCurrency } from '$lib/company/base-currency';
import { userFacingFailure } from '$lib/user-facing-failure';
import { toast } from 'svelte-sonner';
import { companyBaseCurrencyRead } from './settings-reads';
import type { companySettingsText } from './text';

type BaseCurrencyText = Pick<(typeof companySettingsText)['ko'], 'baseCurrencyLoadFailed' | 'saveFailed' | 'saved'>;

const failureContext = 'settings company base currency request failed';

function storedCurrency(): string {
	return companyBaseCurrencyRead.value ?? '';
}

export class CompanyBaseCurrencyState {
	chosen = $state(storedCurrency());
	isPending = $state(companyBaseCurrencyRead.value === undefined);
	isSaving = $state(false);
	loadError = $state('');

	private readonly text: BaseCurrencyText;

	constructor(text: BaseCurrencyText) {
		this.text = text;
	}

	async load(): Promise<void> {
		try {
			await companyBaseCurrencyRead.read();
			if (!this.isSaving) this.chosen = storedCurrency();
		} catch (failure) {
			this.loadError = userFacingFailure(failureContext, failure, { failed: this.text.baseCurrencyLoadFailed });
		} finally {
			this.isPending = false;
		}
	}

	async choose(wanted: string): Promise<void> {
		if (wanted === '' || wanted === this.chosen) return;
		this.chosen = wanted;
		this.isSaving = true;
		try {
			await saveCompanyBaseCurrency(wanted);
			companyBaseCurrencyRead.remember(wanted);
			toast.success(this.text.saved);
		} catch (failure) {
			this.chosen = storedCurrency();
			toast.error(userFacingFailure(failureContext, failure, { failed: this.text.saveFailed }));
		} finally {
			this.isSaving = false;
		}
	}
}
