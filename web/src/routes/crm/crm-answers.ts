import type { CurrencyCatalogue } from '$lib/currency/currency-catalogue';
import type { OrgGroup, UserRecord } from '$lib/organization/types';
import type { CRMDataResponse } from './crm-api-types';
import { isPermissionDenial } from './crm-error';

export type CRMAnswer = Partial<
	CRMDataResponse & {
		currencyCatalogue: CurrencyCatalogue;
		companyBaseCurrency: string;
		people: UserRecord[];
		groups: OrgGroup[];
	}
>;

export type CRMAnswerListener = (answer: CRMAnswer) => void;
export type CRMAnswerCheck = (part: keyof CRMAnswer) => boolean;

export const unansweredCRMData: CRMDataResponse = {
	organizations: [],
	contacts: [],
	opportunities: [],
	activities: [],
	pipelines: [],
	vocabulary: { organization_types: [], pipelines: [] },
	taskVocabulary: {}
};

export async function answering<Answer>(reading: Promise<Answer>, listen: (answer: Answer) => void): Promise<Answer> {
	const answer = await reading;
	listen(answer);
	return answer;
}

export async function everyAnswer<Readings extends readonly unknown[] | []>(
	readings: Readings
): Promise<{ -readonly [Index in keyof Readings]: Awaited<Readings[Index]> }> {
	try {
		return await Promise.all(readings);
	} catch (failure) {
		if (!isPermissionDenial(failure)) await Promise.allSettled(readings);
		throw failure;
	}
}

export class CRMAnswers {
	private known: CRMAnswer = {};
	private readonly listeners: CRMAnswerListener[] = [];

	add = (answer: CRMAnswer): void => {
		this.known = { ...this.known, ...answer };
		for (const listen of this.listeners) listen(answer);
	};

	follow(listen: CRMAnswerListener): void {
		this.listeners.push(listen);
		listen(this.known);
	}
}
