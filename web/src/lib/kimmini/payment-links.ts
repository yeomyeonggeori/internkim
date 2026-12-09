export type KimMiniModel = 'fourGigabytes' | 'sixteenGigabytes';

export const kimMiniModels: readonly KimMiniModel[] = ['fourGigabytes', 'sixteenGigabytes'];

export const kimMiniPaymentLinks: Readonly<Record<KimMiniModel, string>> = {
	fourGigabytes: 'https://buy.stripe.com/3cIaEXaaO1mrdNIeWh3cc07',
	sixteenGigabytes: 'https://buy.stripe.com/28E3cv82G2qvaBw7tP3cc09'
};
