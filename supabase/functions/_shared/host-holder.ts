import { decodeBase64URL } from './base64url.ts';
import { refuse } from './http.ts';

export type TheHolder = { companyID: string; boxKey: string };

export type HoldingAnswer = { data: unknown; error: { message: string } | null; status: number };

export function theHolderNamedBy(answer: HoldingAnswer, verifiedHostSession: string): TheHolder {
	if (answer.error && answer.status !== 401) refuse(502, `the record could not say whose computer this is: ${answer.error.message}`);
	if (answer.data === false) refuse(409, 'another box holds the company, so this computer does not act for it');
	if (answer.data !== true) refuse(403, 'refused');
	return holderClaimsOf(verifiedHostSession);
}

function holderClaimsOf(verifiedHostSession: string): TheHolder {
	const [, payload] = verifiedHostSession.split('.');
	const claims: unknown = JSON.parse(new TextDecoder().decode(decodeBase64URL(payload)));
	if (typeof claims !== 'object' || claims === null || !('app_metadata' in claims)) refuse(403, 'refused');
	const metadata = claims.app_metadata;
	if (typeof metadata !== 'object' || metadata === null) refuse(403, 'refused');
	const companyID: unknown = Reflect.get(metadata, 'company_id');
	const boxKey: unknown = Reflect.get(metadata, 'fleet_id');
	if (typeof companyID !== 'string' || typeof boxKey !== 'string') refuse(403, 'refused');
	return { companyID, boxKey };
}
