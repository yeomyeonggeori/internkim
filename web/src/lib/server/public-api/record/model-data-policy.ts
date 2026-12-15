import { z } from 'zod';
import type { ModelDataPolicy } from '$lib/model-data-policy';

const storedModelDataPolicy = z.object({ zeroDataRetention: z.boolean().optional() });

export function modelDataPolicyOf(rules: Record<string, unknown> | null): ModelDataPolicy {
	const stored = storedModelDataPolicy.safeParse(rules?.modelDataPolicy);
	return { zeroDataRetention: stored.success ? (stored.data.zeroDataRetention ?? false) : false };
}

export function modelDataPolicyChangedBy(
	rules: Record<string, unknown> | null,
	change: Partial<ModelDataPolicy>
): ModelDataPolicy {
	return { zeroDataRetention: change.zeroDataRetention ?? modelDataPolicyOf(rules).zeroDataRetention };
}
