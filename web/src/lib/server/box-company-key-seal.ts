import { z } from 'zod';
import { sealedSecretSchema } from '$lib/company/box';
import { type CompanyKeySeal, type CompanyKeySealRequest } from '$lib/company/company-key-seal';
import type { CallingMember } from './member-request';

type SealingAdministrator = Pick<CallingMember, 'caller' | 'companyID' | 'memberID'>;

const uniqueViolation = '23505';

const sealRecordSchema = z.object({
	recipient: z.string(),
	credential_id: z.string(),
	sealed: sealedSecretSchema.nullable(),
	asked_at: z.string(),
	sealed_at: z.string().nullable()
});

function sealOf(record: z.infer<typeof sealRecordSchema>): CompanyKeySeal {
	return {
		recipient: record.recipient,
		credentialID: record.credential_id,
		sealed: record.sealed,
		askedAt: record.asked_at,
		sealedAt: record.sealed_at
	};
}

export async function companyKeySealsOf(member: SealingAdministrator): Promise<CompanyKeySeal[]> {
	const { data, error } = await member.caller
		.from('company_key_seal')
		.select('recipient, credential_id, sealed, asked_at, sealed_at')
		.order('asked_at', { ascending: true });
	if (error) throw new Error(`company key seals of ${member.memberID}: ${error.message}`);
	return data.map((record) => sealOf(sealRecordSchema.parse(record)));
}

export async function askForCompanyKeySeal(member: SealingAdministrator, request: CompanyKeySealRequest): Promise<CompanyKeySeal[]> {
	const { error } = await member.caller.from('company_key_seal').insert({
		company_id: member.companyID,
		member_id: member.memberID,
		recipient: request.recipient,
		credential_id: request.credentialID
	});
	if (error && error.code !== uniqueViolation) throw new Error(`asking for a company key seal for ${member.memberID}: ${error.message}`);
	return companyKeySealsOf(member);
}
