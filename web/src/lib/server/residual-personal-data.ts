import { z } from 'zod';

export const residualPersonalDataModel = '@cf/cloudflare/clef-flash';

export const hiddenValueMarker = '{{hidden}}';

const residualPersonalDataQuestion = `Does the text still reveal personal data about an individual: a home address, health or medical condition, bank account, personal email, salary, evaluation, legal, financial or religious circumstances? ${hiddenValueMarker} marks a value that was already removed: it reveals nothing, and a sentence whose only personal value is ${hiddenValueMarker} reveals nothing. Business addresses, company emails, money amounts, dates and order numbers are not personal data.`;

export type WorkersAI = {
	run(model: string, input: Record<string, unknown>): Promise<unknown>;
};

const clefAnswerSchema = z.object({
	answers: z.object({ personal: z.object({ noul: z.number().min(0).max(1) }) })
});

export async function residualPersonalDataProbability(ai: WorkersAI, text: string): Promise<number> {
	const answered = await ai.run(residualPersonalDataModel, {
		model: 'clef-flash',
		state: text,
		questions: { personal: { type: 'noul', instructions: residualPersonalDataQuestion } }
	});
	const parsed = clefAnswerSchema.safeParse(answered);
	if (!parsed.success) throw new Error(`${residualPersonalDataModel} answered without a probability: ${JSON.stringify(answered).slice(0, 300)}`);
	return parsed.data.answers.personal.noul;
}
