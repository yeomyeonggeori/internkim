import { saveCreditUsageLimit } from '$lib/company/credits';
import { userFacingFailure } from '$lib/user-facing-failure';
import { untrack } from 'svelte';
import { toast } from 'svelte-sonner';
import type { billingText } from './billing-text';

type LimitText = Pick<(typeof billingText)['ko'], 'saved' | 'saveFailed'>;

export class BillingUsageLimitState {
	limit = $state(0);
	isSaving = $state(false);

	private shownLimit = 0;
	private readonly text: LimitText;
	private readonly savedLimit: () => number;
	private readonly onSaved: () => void;

	constructor(text: LimitText, savedLimit: () => number, onSaved: () => void) {
		this.text = text;
		this.savedLimit = savedLimit;
		this.onSaved = onSaved;
		$effect.pre(() => this.follow(savedLimit()));
	}

	get canBeSaved(): boolean {
		return !this.isSaving && Number.isInteger(this.limit) && this.limit > 0 && this.limit !== this.savedLimit();
	}

	async save(): Promise<void> {
		this.isSaving = true;
		try {
			await saveCreditUsageLimit(this.limit);
			toast.success(this.text.saved);
			this.onSaved();
		} catch (error) {
			toast.error(userFacingFailure('settings billing member usage card request failed', error, { failed: this.text.saveFailed }));
		} finally {
			this.isSaving = false;
		}
	}

	private follow(savedLimit: number): void {
		const isUntouched = untrack(() => this.limit) === this.shownLimit;
		this.shownLimit = savedLimit;
		if (isUntouched) this.limit = savedLimit;
	}
}
