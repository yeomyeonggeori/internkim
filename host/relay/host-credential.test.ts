import { describe, expect, test } from 'bun:test';
import { createHostCredentialReader } from './host-credential';

describe('createHostCredentialReader', () => {
	test('prefers AGENT_API_KEY without touching disk', async () => {
		let stats = 0;
		let reads = 0;
		const readCredential = createHostCredentialReader({
			env: () => ({ AGENT_API_KEY: '  env-secret  ', AGENT_API_KEY_PATH: '/etc/secret' }),
			statFile: async () => {
				stats += 1;
				return { mtimeMs: 1, size: 10 };
			},
			readFile: async () => {
				reads += 1;
				return 'disk-secret';
			}
		});
		expect(await readCredential()).toBe('env-secret');
		expect(stats).toBe(0);
		expect(reads).toBe(0);
	});

	test('caches file credentials while mtimeMs and size are unchanged, and reloads when changed', async () => {
		let meta = { mtimeMs: 1000, size: 8 };
		let content = 'secret-1\n';
		let reads = 0;
		const readCredential = createHostCredentialReader({
			env: () => ({ AGENT_API_KEY_PATH: '/var/lib/internkim/key' }),
			statFile: async () => ({ ...meta }),
			readFile: async () => {
				reads += 1;
				return content;
			}
		});

		expect(await readCredential()).toBe('secret-1');
		expect(await readCredential()).toBe('secret-1');
		expect(reads).toBe(1);

		meta = { mtimeMs: 2000, size: 8 };
		content = 'secret-2\n';
		expect(await readCredential()).toBe('secret-2');
		expect(reads).toBe(2);

		expect(await readCredential()).toBe('secret-2');
		expect(reads).toBe(2);
	});
});
