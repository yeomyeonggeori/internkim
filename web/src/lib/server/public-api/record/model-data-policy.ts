import { z } from 'zod';
import type { ModelDataPolicy } from '$lib/model-data-policy';

const storedModelDataPolicy = z.object({ refusesTraining: z.boolean().optional(), zeroDataRetention: z.boolean().optional() });

export function modelDataPolicyOf(rules: Record<string, unknown> | null): ModelDataPolicy {
	const stored = storedModelDataPolicy.safeParse(rules?.modelDataPolicy);
	const held = stored.success ? stored.data : {};
	return { refusesTraining: held.refusesTraining ?? true, zeroDataRetention: held.zeroDataRetention ?? false };
}

export function modelDataPolicyChangedBy(
	rules: Record<string, unknown> | null,
	change: Partial<ModelDataPolicy>
): ModelDataPolicy {
	const held = modelDataPolicyOf(rules);
	return {
		refusesTraining: change.refusesTraining ?? held.refusesTraining,
		zeroDataRetention: change.zeroDataRetention ?? held.zeroDataRetention
	};
}
