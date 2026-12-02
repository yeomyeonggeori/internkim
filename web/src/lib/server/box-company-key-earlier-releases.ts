import { z } from 'zod';
import { boxKeySchema, sealedSecretSchema } from '$lib/company/box';

export type BoxAwaitingByBothKeys = { publicKey: string; encryptionKey: string };

export function boxesAwaitingByBothKeys(boxes: BoxAwaitingByBothKeys[]): BoxAwaitingByBothKeys[] {
	return boxes.map((box) => ({ publicKey: box.publicKey, encryptionKey: box.encryptionKey }));
}

const keySealedToANamedBoxSchema = z
	.object({ publicKey: boxKeySchema, sealed: sealedSecretSchema })
	.strict()
	.transform((named) => named.sealed);

export const handedOnKeysSchema = z
	.object({ sealedKeys: z.array(z.union([sealedSecretSchema, keySealedToANamedBoxSchema])).min(1).max(64) })
	.strict();
