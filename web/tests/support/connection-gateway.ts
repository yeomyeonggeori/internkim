import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { freePort } from './free-port';
import type { LocalProcesses } from './pinned-messenger-relay';
import { projectURL, publishableKey } from './supabase-environment';

const repositoryRoot = resolve(import.meta.dir, '../../..');
const gatewayDirectory = join(repositoryRoot, 'workers/connection-gateway');

export async function startConnectionGateway(processes: LocalProcesses): Promise<number> {
	const port = freePort();
	const configuration = {
		...JSON.parse(await Bun.file(join(gatewayDirectory, 'wrangler.jsonc')).text()),
		main: join(gatewayDirectory, 'src/index.ts'),
		vars: { SUPABASE_URL: projectURL, SUPABASE_PUBLISHABLE_KEY: publishableKey }
	};
	const configurationPath = join(processes.directory, 'gateway.jsonc');
	writeFileSync(configurationPath, JSON.stringify(configuration));
	const gateway = processes.spawn(
		'gateway',
		[
			'bunx', 'wrangler', 'dev', '--local', '--port', String(port), '--inspector-port', '0',
			'--persist-to', join(processes.directory, 'gateway-state'), '--config', configurationPath
		],
		{ cwd: join(repositoryRoot, 'web'), env: { WRANGLER_CI_DISABLE_CONFIG_WATCHING: 'true' } }
	);
	await processes.untilAnswered('gateway', async () => (await fetch(`http://127.0.0.1:${port}/missing`)).status === 404, gateway);
	return port;
}
