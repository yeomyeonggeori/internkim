import { z } from 'zod';
import { normalizedPairingCode, verifiedBoxSchema, type VerifiedBoxAnswer } from '$lib/company/box';
import { companySlugOf } from '$lib/company-path';
import { verifyBoxCode } from './host-setup-client';

export const ticketMinutes = 2;

const keptKey = 'internkim.verified-box';
const keptSchema = z.object({ companySlug: z.string(), code: z.string(), until: z.number(), box: verifiedBoxSchema });

function keptVerification(publicKey: string, code: string): VerifiedBoxAnswer | null {
	const kept = localStorage.getItem(keptKey);
	if (!kept) return null;
	const verification = keptSchema.safeParse(JSON.parse(kept));
	if (!verification.success || verification.data.until < Date.now()) return null;
	const { companySlug, code: keptCode, box } = verification.data;
	const isTheSame = companySlug === companySlugOf(location.pathname) && keptCode === code && box.publicKey === publicKey;
	return isTheSame ? box : null;
}

export async function verifiedBoxOf(publicKey: string, pairingCode: string): Promise<VerifiedBoxAnswer> {
	const code = normalizedPairingCode(pairingCode);
	const kept = keptVerification(publicKey, code);
	if (kept) return kept;
	const companySlug = companySlugOf(location.pathname);
	const until = Date.now() + ticketMinutes * 60_000;
	const box = await verifyBoxCode(publicKey, pairingCode);
	localStorage.setItem(keptKey, JSON.stringify({ companySlug, code, until, box }));
	return box;
}

export function forgetVerifiedBox(): void {
	localStorage.removeItem(keptKey);
}
