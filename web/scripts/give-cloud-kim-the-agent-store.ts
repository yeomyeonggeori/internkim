//   monkeys run @production bun run web/scripts/give-cloud-kim-the-agent-store.ts

import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { requiredSetting } from './repository-setting';
import { scramVerifierOf } from './scram-verifier';

const repositoryRoot = fileURLToPath(new URL('../../', import.meta.url));
const workerDirectory = `${repositoryRoot}workers/cloud-kim/`;
const writer = 'agent_store_writer';
const transactionPoolerPort = '6543';

function run(command: string[], directory: string, input = ''): string {
	const ran = Bun.spawnSync(command, { cwd: directory, env: process.env, stdin: new TextEncoder().encode(input), stdout: 'pipe', stderr: 'inherit' });
	if (ran.exitCode !== 0) throw new Error(`${command.slice(0, 3).join(' ')} ended with ${ran.exitCode}`);
	return new TextDecoder().decode(ran.stdout);
}

async function linkedPooler(): Promise<URL> {
	const kept = Bun.file(`${repositoryRoot}supabase/.temp/pooler-url`);
	if (!(await kept.exists())) throw new Error('link the project first, with supabase link');
	return new URL((await kept.text()).trim());
}

requiredSetting('CLOUDFLARE_API_TOKEN');
requiredSetting('CLOUDFLARE_ACCOUNT_ID');

const store = await linkedPooler();
const projectReference = store.username.split('.').at(-1);
const password = randomBytes(32).toString('base64url');
store.username = `${writer}.${projectReference}`;
store.password = password;
store.port = transactionPoolerPort;

run(['supabase', 'db', 'query', '--linked', `alter role ${writer} login password '${scramVerifierOf(password)}'`], repositoryRoot);
run(['bunx', 'wrangler', 'secret', 'put', 'AGENT_STORE_URL', '--config', 'wrangler.jsonc'], workerDirectory, store.href);
console.log(`${writer} signs in with a new password, and only the Cloud Kim Worker holds it`);
