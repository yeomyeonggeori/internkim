import { z } from 'zod';

export function changedIdentitiesSchema(description: string) {
  return z.array(z.string().min(1))
    .min(1)
    .refine(identities => new Set(identities).size === identities.length, 'identities are unique')
    .meta({ uniqueItems: true })
    .describe(description);
}
