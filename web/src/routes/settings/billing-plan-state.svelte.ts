import { billingPortalURL, subscriptionCheckoutURL } from '$lib/company/credits';
import { goToPageOutsideTheApp, openPageOutsideTheAppInNewTab } from '$lib/native-shell/external-links';
import { userFacingFailure } from '$lib/user-facing-failure';
import { toast } from 'svelte-sonner';
import type { billingText } from './billing-text';

type PlanText = Pick<(typeof billingText)['ko'], 'managePaymentFailed' | 'subscribeFailed'>;

export class BillingPlanState {
	isOpeningCheckout = $state(false);
	isOpeningPortal = $state(false);

	private readonly text: PlanText;

	constructor(text: PlanText) {
		this.text = text;
	}

	async subscribe(): Promise<void> {
		this.isOpeningCheckout = true;
		try {
			if ((await openPageOutsideTheAppInNewTab(subscriptionCheckoutURL())) === 'blocked') toast.error(this.text.subscribeFailed);
		} catch (error) {
			toast.error(userFacingFailure('settings billing plan card request failed', error, { failed: this.text.subscribeFailed }));
		} finally {
			this.isOpeningCheckout = false;
		}
	}

	async managePayment(): Promise<void> {
		this.isOpeningPortal = true;
		try {
			if ((await goToPageOutsideTheApp(await billingPortalURL())) === 'opened-in-browser') this.isOpeningPortal = false;
		} catch (error) {
			toast.error(userFacingFailure('settings billing plan card request failed', error, { failed: this.text.managePaymentFailed }));
			this.isOpeningPortal = false;
		}
	}}
