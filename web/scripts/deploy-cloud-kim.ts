//   monkeys run @production bun run web/scripts/deploy-cloud-kim.ts --release v0.0.122

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { configurationWithHostImage, hostImageOfRelease, registryHost, registryRepository } from './cloud-kim-image';
import { requiredSetting } from './repository-setting';

const token = requiredSetting('CLOUDFLARE_API_TOKEN');
const accountID = requiredSetting('CLOUDFLARE_ACCOUNT_ID');
const workerDirectory = fileURLToPath(new URL('../../workers/cloud-kim/', import.meta.url));
const deployedConfigurationName = 'wrangler.deployed.jsonc';

const release = process.argv[process.argv.indexOf('--release') + 1];
if (!process.argv.includes('--release') || !release) throw new Error('name the release whose host image to run, as --release vX.Y.Z');

const registryCredentialSchema = z.object({
	success: z.literal(true),
	result: z.object({ username: z.string(), password: z.string() })
});

async function registryCredential(): Promise<{ username: string; password: string }> {
	const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${accountID}/containers/registries/${registryHost}/credentials`, {
		method: 'POST',
		headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
		body: JSON.stringify({ expiration_minutes: 30, permissions: ['push', 'pull'] })
	});
	if (!response.ok) throw new Error(`Cloudflare answered ${response.status} to a registry credential: ${await response.text()}`);
	return registryCredentialSchema.parse(await response.json()).result;
}

function run(command: string[], options: { directory?: string; environment?: Record<string, string>; input?: string } = {}): string {
	const ran = Bun.spawnSync(command, {
		cwd: options.directory,
		env: { ...process.env, ...options.environment },
		stdin: new TextEncoder().encode(options.input ?? ''),
		stdout: 'pipe',
		stderr: 'inherit'
	});
	if (ran.exitCode !== 0) throw new Error(`${command.slice(0, 2).join(' ')} ended with ${ran.exitCode}`);
	return new TextDecoder().decode(ran.stdout).trim();
}

async function copyHostImage(): Promise<string> {
	const environment = { DOCKER_CONFIG: mkdtempSync(`${tmpdir()}/cloud-kim-registry-`) };
	try {
		const { username, password } = await registryCredential();
		run(['crane', 'auth', 'login', registryHost, '--username', username, '--password-stdin'], { environment, input: password });
		const copied = `${registryRepository(accountID)}:${release}`;
		run(['crane', 'copy', '--platform', 'linux/amd64', hostImageOfRelease(release), copied], { environment });
		return `${registryRepository(accountID)}@${run(['crane', 'digest', copied], { environment })}`;
	} finally {
		rmSync(environment.DOCKER_CONFIG, { recursive: true });
	}
}

run([fileURLToPath(new URL('../../tools/build-worker-programs', import.meta.url)), `${workerDirectory}src/programs`]);
const image = await copyHostImage();
const configuration: unknown = Bun.JSONC.parse(await Bun.file(`${workerDirectory}wrangler.jsonc`).text());
await Bun.write(`${workerDirectory}${deployedConfigurationName}`, JSON.stringify(configurationWithHostImage(configuration, image), null, '\t'));
console.log(`deploying with the host image of ${release}`);
console.log(
	run(['bunx', 'wrangler', 'deploy', '--config', deployedConfigurationName], {
		directory: workerDirectory,
		environment: { CLOUDFLARE_API_TOKEN: token, CLOUDFLARE_ACCOUNT_ID: accountID }
	})
);
