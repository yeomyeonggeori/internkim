import { error } from '@sveltejs/kit';
import { z } from 'zod';
import type { Environment } from '../agent-request';
import type { CallingMember } from '../member-request';
import { refuseUnlessTheMeetingIsTheCompanys } from '../meetings/meetings';
import { creditsCharged, refuseUnlessCreditsPay } from '../model-gateway/model-call-charge';
import { creditsOfCost, dollarsPerCreditOf } from '../model-gateway/model-call-cost';

// https://ai.google.dev/gemini-api/docs/pricing: gemini-4-live-translate bills 25 tokens per second of audio, $3.50 per million input and $21 per million output.
const liveInterpretationDollarsPerSecond = { input: (3.5 / 1_000_000) * 25, output: (21 / 1_000_000) * 25 };

const longestReportedSeconds = 3_600;

export const interpretationUsageSchema = z
	.object({
		inputSeconds: z.number().min(0).max(longestReportedSeconds),
		outputSeconds: z.number().min(0).max(longestReportedSeconds)
	})
	.strict();

export type InterpretationUsage = z.infer<typeof interpretationUsageSchema>;

export async function chargeForInterpretation(member: CallingMember, environment: Environment, meetingID: string, asked: unknown): Promise<number> {
	await refuseUnlessTheMeetingIsTheCompanys(member, meetingID);
	const usage = interpretationUsageSchema.safeParse(asked);
	if (!usage.success) error(400, 'interpretation usage names the seconds of audio heard and spoken');
	const payer = { record: member.record, companyID: member.companyID, memberID: member.memberID };
	await refuseUnlessCreditsPay(payer);
	const dollarsPerCredit = dollarsPerCreditOf(environment.MODEL_CREDIT_DOLLARS);
	if (dollarsPerCredit === null) error(402, 'this deployment prices no credit in MODEL_CREDIT_DOLLARS, so it sells no interpretation');
	const credits = creditsOfCost(costOf(usage.data), dollarsPerCredit);
	const failure = await creditsCharged(payer, credits);
	if (failure !== null) error(502, `the interpretation could not be charged: ${failure}`);
	return credits;
}

function costOf(usage: InterpretationUsage): number {
	return usage.inputSeconds * liveInterpretationDollarsPerSecond.input + usage.outputSeconds * liveInterpretationDollarsPerSecond.output;
}
