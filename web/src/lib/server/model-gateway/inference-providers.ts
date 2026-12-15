import { error } from '@sveltejs/kit';
import inferenceProviders from '../../../../../internal/modelladder/inference_providers.json';
import type { ModelDataPolicy } from '$lib/model-data-policy';

type ModelCall = Record<string, unknown>;

const inferenceProviderSlugs: readonly string[] = inferenceProviders.map((provider) => provider.slug);

export function routedWithinDataPolicy(asked: ModelCall, policy: ModelDataPolicy): ModelCall {
	const routing = isObject(asked.provider) ? asked.provider : {};
	return {
		...asked,
		provider: {
			...routing,
			only: permittedProviders(routing.only),
			...(policy.refusesTraining ? { data_collection: 'deny' } : {}),
			...(policy.zeroDataRetention ? { zdr: true } : {})
		}
	};
}

function permittedProviders(askedOnly: unknown): string[] {
	if (askedOnly === undefined || askedOnly === null) return [...inferenceProviderSlugs];
	if (!Array.isArray(askedOnly)) error(400, 'provider.only lists provider slugs');
	const permitted = askedOnly.filter((slug): slug is string => typeof slug === 'string' && isInferenceProvider(slug));
	if (permitted.length === 0) {
		error(400, `none of the providers this call names may receive company data; the ones that may are ${inferenceProviderSlugs.join(', ')}`);
	}
	return permitted;
}

function isInferenceProvider(slug: string): boolean {
	const [provider] = slug.trim().toLowerCase().split('/');
	return inferenceProviderSlugs.includes(provider);
}

function isObject(value: unknown): value is ModelCall {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}
