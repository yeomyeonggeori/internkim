import { SQL } from 'bun';
import { existsSync, mkdtempSync, openSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { generateSecretKey } from 'nostr-tools/pure';
import { controlPlane } from '../../src/lib/server/control-plane';
import { freePort } from './free-port';
import { projectURL, serviceRoleKey } from './supabase-environment';

const repositoryRoot = resolve(import.meta.dir, '../../..');
const shownLogLength = 4000;

export type PinnedMessengerRelay = {
	port: number;
	hadWhatItKept: boolean;
	databaseURL: string;
	removeWhatItKept: () => Promise<void>;
};

export class LocalProcesses {
	readonly directory = mkdtempSync(join(tmpdir(), 'messenger-gateway-'));
	private readonly started: Bun.Subprocess[] = [];

	spawn(name: string, command: string[], options: { cwd?: string; env?: Record<string, string> } = {}): Bun.Subprocess {
		const log = openSync(this.logPath(name), 'a');
		const child = Bun.spawn(command, {
			cwd: options.cwd,
			env: { ...process.env, ...options.env },
			stdout: log,
			stderr: log
		});
		this.started.push(child);
		return child;
	}

	logPath(name: string): string {
		return join(this.directory, `${name}.log`);
	}

	endOfLog(name: string): string {
		const path = this.logPath(name);
		return existsSync(path) ? readFileSync(path, 'utf8').slice(-shownLogLength) : 'nothing was logged';
	}

	async untilAnswered(name: string, probe: () => Promise<boolean>, child: Bun.Subprocess): Promise<void> {
		for (let attempt = 0; attempt < 240; attempt += 1) {
			if (await probe().catch(() => false)) return;
			if (child.exitCode !== null) throw new Error(`${name} exited with ${child.exitCode}:\n${this.endOfLog(name)}`);
			await Bun.sleep(250);
		}
		throw new Error(`${name} never answered:\n${this.endOfLog(name)}`);
	}

	async stop(): Promise<void> {
		for (const child of this.started.toReversed()) {
			child.kill('SIGTERM');
			await Promise.race([child.exited, Bun.sleep(3000)]);
			child.kill('SIGKILL');
		}
	}
}

export async function startPinnedMessengerRelay(
	processes: LocalProcesses,
	name: string,
	publicHost: string,
	{ keepsWhatItHad = false, localPort }: { keepsWhatItHad?: boolean; localPort?: number } = {}
): Promise<PinnedMessengerRelay> {
	const databaseName = `buzz_${name.replaceAll('-', '_')}`;
	const mediaBucket = `buzz-${name}`;
	const client = controlPlane({ projectURL, serviceRoleKey });
	const hasDatabase = keepsWhatItHad && (await databaseExists(databaseName));
	if (!hasDatabase) await asAdministrator(`create database ${databaseName}`);
	const databaseURL = new URL(administratorDatabaseURL());
	databaseURL.pathname = `/${databaseName}`;

	const redisPort = freePort();
	const redis = processes.spawn('redis', ['redis-server', '--port', String(redisPort), '--save', '', '--appendonly', 'no']);
	await processes.untilAnswered(
		'redis',
		async () => (await Bun.connect({ hostname: '127.0.0.1', port: redisPort, socket: { data() {} } })) !== null,
		redis
	);

	const existingBucket = keepsWhatItHad ? await client.storage.getBucket(mediaBucket) : null;
	const bucket = existingBucket?.data ? existingBucket : await client.storage.createBucket(mediaBucket, { public: false });
	if (bucket.error) throw new Error(`the media bucket could not be made: ${bucket.error.message}`);

	const port = localPort ?? freePort();
	const origin = localPort ? `127.0.0.1:${localPort}` : publicHost;
	const relay = processes.spawn('buzz-relay', [relayBinary()], {
		env: {
			BUZZ_S3_ENDPOINT: localPlaneSetting('STORAGE_S3_URL'),
			BUZZ_S3_ACCESS_KEY: localPlaneSetting('S3_PROTOCOL_ACCESS_KEY_ID'),
			BUZZ_S3_SECRET_KEY: localPlaneSetting('S3_PROTOCOL_ACCESS_KEY_SECRET'),
			BUZZ_S3_REGION: localPlaneSetting('S3_PROTOCOL_REGION'),
			BUZZ_S3_BUCKET: mediaBucket,
			BUZZ_S3_ADDRESSING_STYLE: 'path',
			BUZZ_MEDIA_BASE_URL: localPort ? `http://${origin}/media` : `https://${origin}/media`,
			DATABASE_URL: databaseURL.toString(),
			REDIS_URL: `redis://127.0.0.1:${redisPort}`,
			BUZZ_BIND_ADDR: `127.0.0.1:${port}`,
			BUZZ_HEALTH_PORT: String(freePort()),
			BUZZ_METRICS_PORT: String(freePort()),
			RELAY_URL: localPort ? `ws://${origin}` : `wss://${origin}`,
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
		async () => (await fetch(`http://127.0.0.1:${port}/info`, { headers: { Host: origin } })).ok,
		relay
	);
	return {
		port,
		hadWhatItKept: hasDatabase,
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

async function databaseExists(databaseName: string): Promise<boolean> {
	const administrator = new SQL(administratorDatabaseURL());
	const rows = await administrator`select 1 from pg_database where datname = ${databaseName}`;
	await administrator.close();
	return rows.length > 0;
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
