import { decodeJwt, errors } from 'jose';
import { z } from 'zod';

const notificationBody = z.object({ signedPayload: z.string() });

const notificationPayload = z.object({
	data: z.object({ signedTransactionInfo: z.string().optional() }).optional()
});

const namedTransaction = z.object({ transactionId: z.string().regex(/^[0-9]+$/) });

export function transactionNamedByNotification(body: unknown): string | null {
	const sent = notificationBody.safeParse(body);
	if (!sent.success) return null;
	const payload = notificationPayload.safeParse(claimsOf(sent.data.signedPayload));
	const signedTransactionInfo = payload.success ? payload.data.data?.signedTransactionInfo : undefined;
	if (!signedTransactionInfo) return null;
	const transaction = namedTransaction.safeParse(claimsOf(signedTransactionInfo));
	return transaction.success ? transaction.data.transactionId : null;
}

function claimsOf(signed: string): unknown {
	try {
		return decodeJwt(signed);
	} catch (failure) {
		if (failure instanceof errors.JWTInvalid) return null;
		throw failure;
	}
}
