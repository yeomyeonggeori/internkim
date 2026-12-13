import { SQL } from 'bun';
import { mkdtempSync, openSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { generateSecretKey } from 'nostr-tools/pure';
import { controlPlane } from '../../src/lib/server/control-plane';
import { projectURL, serviceRoleKey } from './supabase-environment';

const repositoryRoot = resolve(import.meta.dir, '../../..');

export type PinnedMessengerRelay = {
	port: number;
	databaseURL: string;
	removeWhatItKept: () => Promise<void>;
};

export class LocalProcesses {
	readonly directory = mkdtempSync(join(tmpdir(), 'messenger-gateway-'));
	private readonly started: Bun.Subprocess[] = [];

	spawn(name: string, command: string[], options: { cwd?: string; env?: Record<string, string> } = {}): Bun.Subprocess {
		const log = openSync(join(this.directory, `${name}.log`), 'a');
		const child = Bun.spawn(command, {
			cwd: options.cwd,
			env: { ...process.env, ...options.env },
			stdout: log,
			stderr: log
		});
		this.started.push(child);
		return child;
	}

	async untilAnswered(name: string, probe: () => Promise<boolean>, child: Bun.Subprocess): Promise<void> {
		for (let attempt = 0; attempt < 240; attempt += 1) {
			if (await probe().catch(() => false)) return;
			if (child.exitCode !== null) throw new Error(`${name} exited with ${child.exitCode}; see ${this.directory}/${name}.log`);
			await Bun.sleep(250);
		}
		throw new Error(`${name} never answered; see ${this.directory}/${name}.log`);
	}

	async stop(): Promise<void> {
		for (const child of this.started.toReversed()) {
			child.kill('SIGTERM');
			await Promise.race([child.exited, Bun.sleep(3000)]);
			child.kill('SIGKILL');
		}
	}
}

export function freePort(): number {
	const probe = Bun.serve({ port: 0, fetch: () => new Response('') });
	const port = probe.port;
	probe.stop(true);
	if (port === undefined) throw new Error('the port probe bound no port');
	return port;
}

export async function startPinnedMessengerRelay(
	processes: LocalProcesses,
	name: string,
	publicHost: string
): Promise<PinnedMessengerRelay> {
	const databaseName = `buzz_${name.replaceAll('-', '_')}`;
	const mediaBucket = `buzz-${name}`;
	const client = controlPlane({ projectURL, serviceRoleKey });
	await asAdministrator(`create database ${databaseName}`);
	const databaseURL = new URL(administratorDatabaseURL());
	databaseURL.pathname = `/${databaseName}`;

	const redisPort = freePort();
	const redis = processes.spawn('redis', ['redis-server', '--port', String(redisPort), '--save', '', '--appendonly', 'no']);
	await processes.untilAnswered(
		'redis',
		async () => (await Bun.connect({ hostname: '127.0.0.1', port: redisPort, socket: { data() {} } })) !== null,
		redis
	);

	const bucket = await client.storage.createBucket(mediaBucket, { public: false });
	if (bucket.error) throw new Error(`the media bucket could not be made: ${bucket.error.message}`);

	const port = freePort();
	const relay = processes.spawn('buzz-relay', [relayBinary()], {
		env: {
			BUZZ_S3_ENDPOINT: localPlaneSetting('STORAGE_S3_URL'),
			BUZZ_S3_ACCESS_KEY: localPlaneSetting('S3_PROTOCOL_ACCESS_KEY_ID'),
			BUZZ_S3_SECRET_KEY: localPlaneSetting('S3_PROTOCOL_ACCESS_KEY_SECRET'),
			BUZZ_S3_REGION: localPlaneSetting('S3_PROTOCOL_REGION'),
			BUZZ_S3_BUCKET: mediaBucket,
			BUZZ_S3_ADDRESSING_STYLE: 'path',
			BUZZ_MEDIA_BASE_URL: `https://${publicHost}/media`,
			DATABASE_URL: databaseURL.toString(),
			REDIS_URL: `redis://127.0.0.1:${redisPort}`,
			BUZZ_BIND_ADDR: `127.0.0.1:${port}`,
			BUZZ_HEALTH_PORT: String(freePort()),
			RELAY_URL: `wss://${publicHost}`,
			BUZZ_AUTO_MIGRATE: '1',
			BUZZ_REQUIRE_RELAY_MEMBERSHIP: 'false',
			BUZZ_MEDIA_READ_MODE: 'enforce',
			BUZZ_V1_ENABLED: 'true',
			BUZZ_GIT_CONFORMANCE_PROBE: 'false',
			BUZZ_GIT_REPO_PATH: join(processes.directory, 'repos'),
			BUZZ_RELAY_PRIVATE_KEY: Buffer.from(generateSecretKey()).toString('hex'),
			RUST_LOG: 'buzz_relay=info,buzz_media=info'
		}
	});
	await processes.untilAnswered(
		'buzz-relay',
		async () => (await fetch(`http://127.0.0.1:${port}/info`, { headers: { Host: publicHost } })).ok,
		relay
	);
	return {
		port,
		databaseURL: databaseURL.toString(),
		removeWhatItKept: async () => {
			await client.storage.emptyBucket(mediaBucket);
			await client.storage.deleteBucket(mediaBucket);
			await asAdministrator(`drop database if exists ${databaseName} with (force)`);
		}
	};
}

function relayBinary(): string {
	const directory = process.platform === 'darwin' ? 'buzz-relay-darwin-arm64' : 'buzz-relay';
	return join(repositoryRoot, '.dependency', directory, 'buzz-relay');
}

function administratorDatabaseURL(): string {
	const named = process.env.SUPABASE_DB_URL ?? '';
	if (!named) throw new Error('SUPABASE_DB_URL is not set; run this as "bun run test:messenger-gateway"');
	return named;
}

async function asAdministrator(statement: string): Promise<void> {
	const administrator = new SQL(administratorDatabaseURL());
	await administrator.unsafe(statement);
	await administrator.close();
}

let cachedLocalPlaneStatusOutput: string | null = null;

function localPlaneSetting(name: string): string {
	if (cachedLocalPlaneStatusOutput === null) {
		const status = Bun.spawnSync(
			[join(repositoryRoot, 'tools/with-local-plane'), '--within', '30', 'supabase', 'status', '--env', '--output-format', 'text'],
			{ cwd: repositoryRoot }
		);
		if (status.exitCode !== 0) {
			throw new Error(`supabase status failed (exit ${status.exitCode}): ${status.stderr.toString()}`);
		}
		cachedLocalPlaneStatusOutput = status.stdout.toString();
	}
	const line = cachedLocalPlaneStatusOutput.split('\n').find((entry) => entry.startsWith(`${name}=`));
	const value = line?.slice(name.length + 1).replace(/^(["'])(.*)\1$/, '$2') ?? '';
	if (!value) throw new Error(`the local plane names no ${name}`);
	return value;
}
