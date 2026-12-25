import { z } from 'zod';
import { normalizedPairingCode, verifiedBoxSchema, type VerifiedBoxAnswer } from '$lib/company/box';
import { companySlugOf } from '$lib/company-path';
import { verifyBoxCode } from './host-setup-client';

const keptKey = 'internkim.verified-box';
const keptSchema = z.object({ companySlug: z.string(), code: z.string(), box: verifiedBoxSchema });

function keptVerification(publicKey: string, code: string): VerifiedBoxAnswer | null {
	const kept = sessionStorage.getItem(keptKey);
	if (!kept) return null;
	const verification = keptSchema.safeParse(JSON.parse(kept));
	if (!verification.success) return null;
	const { companySlug, code: keptCode, box } = verification.data;
	const isTheSame = companySlug === companySlugOf(location.pathname) && keptCode === code && box.publicKey === publicKey;
	return isTheSame ? box : null;
}

export async function verifiedBoxOf(publicKey: string, pairingCode: string): Promise<VerifiedBoxAnswer> {
	const code = normalizedPairingCode(pairingCode);
	const kept = keptVerification(publicKey, code);
	if (kept) return kept;
	const box = await verifyBoxCode(publicKey, pairingCode);
	sessionStorage.setItem(keptKey, JSON.stringify({ companySlug: companySlugOf(location.pathname), code, box }));
	return box;
}

export function forgetVerifiedBox(): void {
	sessionStorage.removeItem(keptKey);
}
