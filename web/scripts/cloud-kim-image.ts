import { z } from 'zod';

export const registryHost = 'registry.cloudflare.com';

const imageName = 'cloud-kim-host';

export function hostImageOfRelease(release: string): string {
	return `ghcr.io/yeomyeonggeori/${imageName}:${release}`;
}

export function registryRepository(accountID: string): string {
	return `${registryHost}/${accountID}/${imageName}`;
}

const configurationSchema = z.looseObject({ containers: z.tuple([z.looseObject({})]) });

export function configurationWithHostImage(configuration: unknown, image: string): unknown {
	const { containers, ...rest } = configurationSchema.parse(configuration);
	return { ...rest, containers: [{ ...containers[0], images: { host: { image } } }] };
}
