import { loadCompanyBaseCurrency } from '$lib/company/base-currency';
import { loadCurrencyCatalogue } from '$lib/currency/currency-catalogue';
import { answering, everyAnswer, type CRMAnswerListener } from './crm-answers';
import type { CRMDataSnapshot } from './crm-data-cache';
import { loadCRMData } from './crm-data-source';

type CRMWholeRead = Pick<CRMDataSnapshot, 'data' | 'currencyCatalogue' | 'companyBaseCurrency'>;

export async function readWholeCRM(listen: CRMAnswerListener = () => {}): Promise<CRMWholeRead> {
	const [data, currencyCatalogue, companyBaseCurrency] = await everyAnswer([
		loadCRMData(undefined, undefined, listen),
		answering(loadCurrencyCatalogue(), (currencyCatalogue) => listen({ currencyCatalogue })),
		answering(loadCompanyBaseCurrency(), (companyBaseCurrency) => listen({ companyBaseCurrency }))
	]);
	return { data, currencyCatalogue, companyBaseCurrency };
}
