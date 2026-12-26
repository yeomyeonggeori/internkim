import { expect, test } from 'bun:test';
import { configurationWithHostImage, hostImageOfRelease, registryRepository } from '../../../scripts/cloud-kim-image';
import workflow from '../../../../.github/workflows/cloud-kim-image.yml' with { type: 'text' };
import configurationText from '../../../../workers/cloud-kim/wrangler.jsonc' with { type: 'text' };

const image = `${registryRepository('0123456789abcdef')}@sha256:${'a'.repeat(64)}`;

test('the worker is deployed with the host image beside what its configuration says', () => {
	expect(configurationWithHostImage(Bun.JSONC.parse(configurationText), image)).toMatchObject({
		name: 'internkim-cloud-kim',
		main: 'src/index.ts',
		containers: [{ class_name: 'CompanyComputer', scheduling_policy: 'durable_object', images: { host: { image } } }]
	});
});

test('the image is the one the release workflow publishes', () => {
	const published = hostImageOfRelease('v1.2.3').split('/').at(-1)?.split(':')[0];
	expect(workflow).toContain(`/${published}:`);
});
