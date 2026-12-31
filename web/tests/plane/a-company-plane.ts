// A company plane, brought up the way a company's own box brings it up, with the
// two messengers standing in as recorders.
//
// The bug this exists for was not a logic bug. The company box once started
// capabilityd without --chatd-platform, so every message tool answered "sent"
// while reaching nothing. No unit test can reach that, because the defect is in
// how the processes are started. So this starts them.

import { SQL } from 'bun';
import { existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { addMember, claimMemberFor, provisionCompany } from '../../src/lib/server/control-plane';
import {
	aConnectorNobodyRuns,
	aMessengerNobodyRuns,
	type ARecordingMessenger
} from './a-messenger-nobody-runs';
import { aModelNobodyPaysFor, type AModelNobodyPaysFor } from './a-model-nobody-pays-for';
import { theArgumentsThatStart } from '../support/the-package-units';
import { claimABoxWithItsSession } from '../support/a-claimed-box';
import { freePort } from '../support/free-port';

const repositoryRoot = join(import.meta.dir, '..', '..', '..');

export type ACompanyPlane = {
	runIdentifier: string;
	companyID: string;
	admin: SupabaseClient;
	people: { email: string; name: string; memberID: string }[];
	serviceToken: string;
	admindURL: string;
	blueclawURL: string;
	blueclawDatabaseURL: string;
	requesterSocketPath: string;
	capabilitySocketPath: string;
	blueclawACPSocketPath: string;
	relayInboundURL: string;
	workspaceRootPath: string;
	runtimeConfigurationPath: string;
	connector: ARecordingMessenger;
	messenger: ARecordingMessenger;
	model: AModelNobodyPaysFor;
	messengerPlatform: string;
	/** Stops one daemon and starts it again, leaving the rest of the plane up. */
	restartBlueclaw: () => Promise<void>;
	restartRelay: () => Promise<void>;
	stop: () => Promise<void>;
};

type PlaneRequest = {
	/** The messenger this company runs. Every process is told this one name. */
	messengerPlatform?: string;
	/** Tell one process a different name, to prove the plane refuses to start. */
	disagreeAbout?: 'capabilityd' | 'admind';
	/** Which path admits an inbound message. The relay starts either way. */
	inbound?: 'connectors' | 'acp';
	/** Models the agent reaches instead of the stand-in every plane starts with. */
	languageModel?: PlaneLanguageModel;
	keepRunDirectory?: boolean;
};

type PlaneModelEndpoint = { endpoint: string; model: string };

export type PlaneLanguageModel = {
	everyTier: PlaneModelEndpoint;
	decision: PlaneModelEndpoint;
	wordsOnly: PlaneModelEndpoint;
};

const renderedRuntimeSchema = z.looseObject({
	languageModel: z.looseObject({ tiers: z.record(z.string(), z.unknown()) })
});

function reachOtherModels(runtimeConfigurationPath: string, { everyTier, decision, wordsOnly }: PlaneLanguageModel): void {
	const rendered = renderedRuntimeSchema.parse(JSON.parse(readFileSync(runtimeConfigurationPath, 'utf8')));
	const tiers = Object.fromEntries(Object.keys(rendered.languageModel.tiers).map((tier) => [tier, [everyTier]]));
	const languageModel = { ...rendered.languageModel, tiers, decision, wordsOnly };
	writeFileSync(runtimeConfigurationPath, JSON.stringify({ ...rendered, languageModel }));
}

type CapabilitydPlaneArguments = {
	socketPath: string;
	blueclawWorkspacePath: string;
	openRouterKeyPath: string;
	blueclawURL: string;
	embeddingServerURL: string;
	admindURL: string;
	chatdEndpoint: string;
	chatdPlatform: string;
	serviceTokenPath: string;
	deviceBrowserPath: string;
	deviceBrowserStateDirectory: string;
	fileReadPythonPath: string;
	admindSocketPath: string;
	relayURL: string;
	centralPlaneURL: string;
	centralPlaneAppURL: string;
	modelRouteListenAddress: string;
	pluginCheckoutsPath: string;
	externalServerListenAddress: string;
	speechServerURL: string;
	hostAssetStorePath: string;
};

type EmbeddingServerPlaneArguments = {
	listenAddress: string;
	libraryPath: string;
	modelPath: string;
	cachePath: string;
};

type BlueclawPlaneArguments = {
	runtimeConfigurationPath: string;
	policyPath: string;
	acpSocketPath: string;
	inbound: string;
};

type AdmindPlaneArguments = {
	listenAddress: string;
	blueclawWorkspacePath: string;
	capabilitySocketPath: string;
	chatdEndpoint: string;
	chatdPlatform: string;
	relayURL: string;
	serviceTokenPath: string;
	blueclawURL: string;
	blueclawPolicyPath: string;
	buzzKeySeedPath: string;
	buzzDatabaseURLPath: string;
	buzzRelayKeyPath: string;
	buzzAdminCommandPath: string;
	buzzRelayURL: string;
	buzzRelayPublicURL: string;
	buzzAccountLinksPath: string;
	centralPlaneAppURL: string;
	centralPlaneAgentKeyPath: string;
	blueclawAssertionKeyPath: string;
	centralPlaneProjectURL: string;
	centralPlanePublishableKey: string;
	listenSocketPath: string;
	stateDirectory: string;
	databasePath: string;
	agentProfilePicturePath: string;
};

export function hostServiceHeaders(serviceToken: string, headers: Record<string, string> = {}): Record<string, string> {
	return { ...headers, Authorization: `Bearer ${serviceToken}` };
}

export function capabilitydArgumentsForPlane(argumentsForPlane: CapabilitydPlaneArguments): string[] {
	return theArgumentsThatStart(
		'internkim-capabilityd',
		{
			'--socket': argumentsForPlane.socketPath,
			'--openrouter-key': argumentsForPlane.openRouterKeyPath,
			'--blueclaw-url': argumentsForPlane.blueclawURL,
			'--embedding-url': argumentsForPlane.embeddingServerURL,
			'--blueclaw-workspace': argumentsForPlane.blueclawWorkspacePath,
			'--admind-url': argumentsForPlane.admindURL,
			'--admind-socket': argumentsForPlane.admindSocketPath,
			'--chatd-endpoint': argumentsForPlane.chatdEndpoint,
			'--chatd-platform': argumentsForPlane.chatdPlatform,
			'--service-token': argumentsForPlane.serviceTokenPath,
			'--device-browser': argumentsForPlane.deviceBrowserPath,
			'--device-browser-state-dir': argumentsForPlane.deviceBrowserStateDirectory,
			'--device-browser-first-port': '9230',
			'--device-browser-capacity': '1',
			'--device-browser-user': 'blueclaw',
			'--file-read-python': argumentsForPlane.fileReadPythonPath,
			'--relay-url': argumentsForPlane.relayURL,
			'--central-plane-url': argumentsForPlane.centralPlaneURL,
			'--central-plane-app-url': argumentsForPlane.centralPlaneAppURL,
			'--model-route-listen': argumentsForPlane.modelRouteListenAddress,
			'--plugin-checkouts': argumentsForPlane.pluginCheckoutsPath,
			'--external-server-listen': argumentsForPlane.externalServerListenAddress,
			'--speech-url': argumentsForPlane.speechServerURL,
			'--host-asset-store': argumentsForPlane.hostAssetStorePath
		}
	);
}

export function embeddingServerArgumentsForPlane(argumentsForPlane: EmbeddingServerPlaneArguments): string[] {
	return theArgumentsThatStart('internkim-embedding', {
		'-listen': argumentsForPlane.listenAddress,
		'-library': argumentsForPlane.libraryPath,
		'-model': argumentsForPlane.modelPath,
		'-cache': argumentsForPlane.cachePath
	});
}

export function blueclawArgumentsForPlane(argumentsForPlane: BlueclawPlaneArguments): string[] {
	return theArgumentsThatStart('blueclaw', {
		'-runtime': argumentsForPlane.runtimeConfigurationPath,
		'-policy': argumentsForPlane.policyPath,
		'-acp-socket': argumentsForPlane.acpSocketPath,
		'-inbound': argumentsForPlane.inbound
	});
}

export function admindArgumentsForPlane(argumentsForPlane: AdmindPlaneArguments): string[] {
	return theArgumentsThatStart(
		'internkim-admind',
		{
			'-listen': argumentsForPlane.listenAddress,
			'-listen-socket': argumentsForPlane.listenSocketPath,
			'-capability-socket': argumentsForPlane.capabilitySocketPath,
			'-chatd-endpoint': argumentsForPlane.chatdEndpoint,
			'-chatd-platform': argumentsForPlane.chatdPlatform,
			'-relay-url': argumentsForPlane.relayURL,
			'-service-token': argumentsForPlane.serviceTokenPath,
			'-blueclaw-url': argumentsForPlane.blueclawURL,
			'-blueclaw-workspace': argumentsForPlane.blueclawWorkspacePath,
			'-blueclaw-policy': argumentsForPlane.blueclawPolicyPath,
			'-buzz-key-seed-path': argumentsForPlane.buzzKeySeedPath,
			'-buzz-database-url-path': argumentsForPlane.buzzDatabaseURLPath,
			'-buzz-relay-key-path': argumentsForPlane.buzzRelayKeyPath,
			'-buzz-admin-command': argumentsForPlane.buzzAdminCommandPath,
			'-buzz-relay-url': argumentsForPlane.buzzRelayURL,
			'-buzz-relay-public-url': argumentsForPlane.buzzRelayPublicURL,
			'-buzz-account-links': argumentsForPlane.buzzAccountLinksPath,
			'-central-plane-app-url': argumentsForPlane.centralPlaneAppURL,
			'-central-plane-agent-key': argumentsForPlane.centralPlaneAgentKeyPath,
			'-blueclaw-assertion-key': argumentsForPlane.blueclawAssertionKeyPath,
			'-central-plane-project-url': argumentsForPlane.centralPlaneProjectURL,
			'-central-plane-publishable-key': argumentsForPlane.centralPlanePublishableKey,
			'-agent-profile-picture': argumentsForPlane.agentProfilePicturePath
		},
		{
			'-state-dir': argumentsForPlane.stateDirectory,
			'-database': argumentsForPlane.databasePath
		}
	);
}

function messengerAddressOf(slug: string, appURL: string): string {
	const described = Bun.spawnSync([
		join(environmentValue('COMPANY_PLANE_BIN'), 'describe-company-host'),
		'messenger-url',
		slug,
		appURL
	]);
	if (described.exitCode !== 0) {
		throw new Error(`describe-company-host named no messenger for ${appURL}: ${described.stderr.toString()}`);
	}
	return described.stdout.toString().trim();
}

function environmentValue(name: string): string {
	const value = process.env[name];
	if (!value) throw new Error(`${name} is not set; run this through ./internkim dev plane`);
	return value;
}

// A company box holds no personal access token: one here is a second path to the
// record that skips approval, requester identity and POSIX isolation. Whoever
// runs this has one in their own shell, and the box is not their shell.
function theBoxEnvironment(): Record<string, string | undefined> {
	const environment = { ...process.env };
	delete environment.INTERNKIM_TOKEN;
	return environment;
}

// Somebody joins by claiming the seat their address was invited to, and that is
// what turns them from pending into active. Writing user_id by hand leaves them
// on the roster and unable to act, which the public API answers as "not active
// member" — so the sandbox arrives the way a person does.
async function arrive(admin: SupabaseClient, email: string): Promise<void> {
	const account = await admin.auth.admin.createUser({
		email,
		password: 'seed-password',
		email_confirm: true
	});
	if (account.error) throw new Error(`${email}: ${account.error.message}`);
	const claimed = await claimMemberFor(admin, account.data.user.id, email);
	if (!claimed) throw new Error(`${email} has no seat to claim`);
}

// blueclaw gets a database of its own for each run, created on the way in and
// dropped on the way out; nothing else in the database is touched.
function databaseURLFor(databaseName: string): string {
	const base = new URL(environmentValue('COMPANY_PLANE_DB_URL'));
	base.pathname = `/${databaseName}`;
	return base.toString();
}

// Bun speaks postgres, so the harness can create and remove its run database.
async function runPostgres(statement: string): Promise<void> {
	const client = new SQL(environmentValue('COMPANY_PLANE_DB_URL'));
	try {
		await client.unsafe(statement);
	} finally {
		await client.close();
	}
}

// A process that fails to start has already said why; the sandbox keeps that
// where a reader can find it rather than letting it scroll past the scenarios.
function logsTo(path: string): { stdout: number; stderr: number } {
	const descriptor = openSync(path, 'a');
	return { stdout: descriptor, stderr: descriptor };
}

// The replacement takes the old one's place in the list the plane shuts down, so
// a restarted daemon is still killed on the way out.
async function startAgain(
	started: Bun.Subprocess[],
	running: Bun.Subprocess,
	start: () => Bun.Subprocess
): Promise<Bun.Subprocess> {
	running.kill('SIGTERM');
	await Promise.race([running.exited, Bun.sleep(5000)]);
	running.kill('SIGKILL');
	await running.exited;
	const replacement = start();
	const index = started.indexOf(running);
	if (index === -1) started.push(replacement);
	else started[index] = replacement;
	return replacement;
}

async function untilReady(what: string, ready: () => Promise<boolean>, seconds = 30, child?: ReturnType<typeof Bun.spawn>): Promise<void> {
	for (let attempt = 0; attempt < seconds * 4; attempt += 1) {
		if (await ready()) return;
		if (child && child.exitCode !== null) throw new Error(`${what} exited with code ${child.exitCode}`);
		await Bun.sleep(250);
	}
	throw new Error(`${what} never became ready`);
}

// Every process that can name a messenger is told the same one, and the plane
// says so before it hands itself to a test. A plane that disagrees with itself
// is the shape of the bug, so it is refused here rather than discovered later in
// a message that went somewhere nobody reads.
function refuseAPlaneThatDisagreesWithItself(named: Record<string, string>): void {
	const distinct = [...new Set(Object.values(named))];
	if (distinct.length === 1) return;
	const table = Object.entries(named)
		.map(([process, platform]) => `  ${process.padEnd(14)} ${platform || '(told nothing)'}`)
		.join('\n');
	throw new Error(
		`this plane disagrees with itself about which messenger the company runs:\n${table}\n` +
			`a message sent through it lands on whichever one capabilityd was told, and answers "sent" either way`
	);
}

export async function aCompanyPlane(request: PlaneRequest = {}): Promise<ACompanyPlane> {
	const messengerPlatform = request.messengerPlatform ?? 'buzz';
	const runIdentifier = crypto.randomUUID().slice(0, 8);
	const projectURL = environmentValue('SUPABASE_URL');
	const serviceRoleKey = environmentValue('SUPABASE_SECRET_KEY');
	const binaryDirectory = environmentValue('COMPANY_PLANE_BIN');
	const stateRoot = environmentValue('COMPANY_PLANE_STATE_ROOT');

	// A plane that disagrees with itself is refused before anything is created, so
	// proving it refuses costs no directory to clean up.
	const capabilitydPlatform =
		request.disagreeAbout === 'capabilityd' ? 'mattermost' : messengerPlatform;
	const admindPlatform = request.disagreeAbout === 'admind' ? 'mattermost' : messengerPlatform;
	refuseAPlaneThatDisagreesWithItself({
		capabilityd: capabilitydPlatform,
		admind: admindPlatform,
		connector: messengerPlatform
	});

	const runDirectory = join(stateRoot, runIdentifier);
	const pluginCheckoutsPath = join(runDirectory, 'plugins');
	// Unix systems cap a socket path, and a repository path plus a run identifier
	// gets close, so the sockets live somewhere short.
	const socketDirectory = join(tmpdir(), `ikplane-${runIdentifier}`);
	mkdirSync(join(runDirectory, 'state'), { recursive: true });
	mkdirSync(join(runDirectory, 'secrets'), { recursive: true });
	mkdirSync(join(runDirectory, 'workspace', '.blueclaw'), { recursive: true });
	mkdirSync(socketDirectory, { recursive: true });

	const admin = createClient(projectURL, serviceRoleKey, {
		auth: { autoRefreshToken: false, persistSession: false }
	});

	const serviceToken = `${crypto.randomUUID()}${crypto.randomUUID()}`;
	const connector = aConnectorNobodyRuns(serviceToken);
	const messenger = aMessengerNobodyRuns();
	let model: AModelNobodyPaysFor | undefined;
	const started: Bun.Subprocess[] = [];
	let companyID = '';
	let droppableDatabase = '';

	// A run that failed is the one whose logs somebody wants. Removing them on the
	// way out is how a sandbox becomes as hard to diagnose as the thing it replaced.
	let broughtUp = false;

	const stop = async () => {
		for (const child of started) child.kill('SIGTERM');
		await Promise.race([Promise.all(started.map((child) => child.exited)), Bun.sleep(2000)]);
		for (const child of started) child.kill('SIGKILL');
		connector.stop();
		messenger.stop();
		model?.stop();
		if (companyID) {
			await admin.from('company').delete().eq('id', companyID);
		}
		if (droppableDatabase) {
			await runPostgres(`DROP DATABASE IF EXISTS ${droppableDatabase} WITH (FORCE)`).catch(() => {});
		}
		rmSync(socketDirectory, { recursive: true, force: true });
		const keepAsked = request.keepRunDirectory || process.env.COMPANY_PLANE_KEEP === '1';
		if (broughtUp && !keepAsked) {
			rmSync(runDirectory, { recursive: true, force: true });
		} else if (!broughtUp) {
			console.error(`[plane] the plane did not come up; its logs are in ${runDirectory}`);
		}
	};

	try {
		const standInModel = await aModelNobodyPaysFor(
			join(binaryDirectory, 'blueclaw-model-stand-in'),
			freePort(),
			join(runDirectory, 'model.log')
		);
		model = standInModel;
		const company = await provisionCompany(
			admin,
			{
				name: '평면 점검',
				slug: `plane-${runIdentifier}`,
				country: 'KR',
				locale: 'ko',
				timezone: 'Asia/Seoul'
			},
			`sample-${runIdentifier}@example.test`
		);
		companyID = company.companyID;
		const colleagueEmail = `example-${runIdentifier}@example.test`;
		const colleagueID = await addMember(admin, companyID, colleagueEmail);
		await admin.from('member').update({ name: '이샘플' }).eq('id', company.adminMemberID);
		await admin.from('member').update({ name: '박예시' }).eq('id', colleagueID);
		// A member without an account is on the roster and cannot act, which the
		// public API answers as "not active member" — so both of them sign in.
		await arrive(admin, `sample-${runIdentifier}@example.test`);
		await arrive(admin, colleagueEmail);
		const box = await claimABoxWithItsSession(
			{ projectURL, serviceRoleKey, signingKey: environmentValue('SUPABASE_JWT_SIGNING_KEY') },
			companyID
		);

		const agentKeyPath = join(runDirectory, 'secrets', 'agent-key');
		writeFileSync(agentKeyPath, `${box.session.accessToken}\n`, { mode: 0o600 });
		writeFileSync(join(runDirectory, 'secrets', 'buzz-key-seed'), `${crypto.randomUUID()}\n`, {
			mode: 0o600
		});
		const blueclawAssertionKeyPath = join(runDirectory, 'secrets', 'blueclaw-assertion-key');
		writeFileSync(blueclawAssertionKeyPath, `${crypto.randomUUID()}\n`, { mode: 0o600 });
		const serviceTokenPath = join(runDirectory, 'secrets', 'service-token');
		writeFileSync(serviceTokenPath, `${serviceToken}\n`, { mode: 0o600 });
		const openRouterKeyPath = join(runDirectory, 'secrets', 'openrouter-key');
		writeFileSync(openRouterKeyPath, 'the-model-stand-in-takes-any-key\n', { mode: 0o600 });
		const ownership = Bun.spawnSync(['chown', '-R', 'blueclaw:blueclaw', runDirectory, socketDirectory]);
		if (ownership.exitCode !== 0) {
			throw new Error(`the service account could not own its plane files: ${ownership.stderr.toString()}`);
		}

		const admindPort = freePort();
		const blueclawPort = freePort();
		const blueclawURL = `http://127.0.0.1:${blueclawPort}`;
		const admindURL = `http://127.0.0.1:${admindPort}`;
		const capabilitySocketPath = join(socketDirectory, 'capability.sock');
		const blueclawACPSocketPath = join(socketDirectory, 'blueclaw-acp.sock');
		const arrivalsPort = freePort();
		const modelRouteListenAddress = `127.0.0.1:${freePort()}`;
		const externalServerListenAddress = `127.0.0.1:${freePort()}`;
		const relayInboundURL = `http://127.0.0.1:${arrivalsPort}/inbound`;
		// The public API only trusts a requester that arrived on this socket, which is
		// the door the relay uses; over TCP the same call is an anonymous 401.
		const requesterSocketPath = join(socketDirectory, 'admind.sock');

		const planeDirectory = dirname(binaryDirectory);
		const embeddingPort = freePort();
		const embeddingServerURL = `http://127.0.0.1:${embeddingPort}`;
		const embeddingCachePath = join(runDirectory, 'embedding-cache');
		mkdirSync(embeddingCachePath);
		const embeddingServer = Bun.spawn(
			[
				join(binaryDirectory, 'internkim-embedding'),
				...embeddingServerArgumentsForPlane({
					listenAddress: `127.0.0.1:${embeddingPort}`,
					libraryPath: join(planeDirectory, 'litert-lm', 'liblitert-lm'),
					modelPath: join(planeDirectory, 'models', 'embeddinggemma-2-text-270m.litertlm'),
					cachePath: embeddingCachePath
				})
			],
			{ ...logsTo(join(runDirectory, 'embedding-server.log')), cwd: runDirectory, env: theBoxEnvironment() }
		);
		started.push(embeddingServer);
		await untilReady(
			'the embedding server',
			async () => (await fetch(`${embeddingServerURL}/health`).catch(() => undefined))?.ok === true,
			120,
			embeddingServer
		);

		// blueclaw keeps its own record, so each run gets a database of its own.
		const databaseName = `plane_${runIdentifier}`;
		await runPostgres(`CREATE DATABASE ${databaseName}`);
		droppableDatabase = databaseName;
		const blueclawDatabaseURL = databaseURLFor(databaseName);

		// The same renderer the package's prepare script calls. A plane that writes
		// its own runtime document proves nothing about the one a company runs on.
		const runtimeConfigurationPath = join(runDirectory, 'runtime.json');
		const policyPath = join(runDirectory, 'policy.json');
		// blueclaw starts with nobody in it, exactly as internkim-prepare writes it
		// when no policy is mounted. Who works here arrives the way it arrives on a
		// real box: admind reads the company's roster and reconciles it on.
		writeFileSync(
			policyPath,
			'{"people":[],"circles":[],"resourceAccess":[],"channels":[],"retention":{}}\n'
		);

		const render = Bun.spawnSync(
			[
				join(repositoryRoot, 'tools', 'render-company-runtime'),
				'--template',
				join(repositoryRoot, 'host', 'runtime.template.json'),
				'--capabilityd',
				join(binaryDirectory, 'internkim-capabilityd'),
				'--out',
				runtimeConfigurationPath,
				'--work',
				runDirectory
			],
			{
				env: {
					...theBoxEnvironment(),
					DATABASE_URL: blueclawDatabaseURL,
					MESSENGER_PLATFORM: messengerPlatform,
					BLUECLAW_BASE_URL: blueclawURL,
					CAPABILITY_SOCKET_PATH: capabilitySocketPath,
					CHATD_ENDPOINT: connector.url,
					MODEL_ENDPOINT: standInModel.url,
					MODEL_API_KEY_PATH: openRouterKeyPath,
					MODEL_ROUTE_URL: `http://${modelRouteListenAddress}`,
					ADMIN_ASSERTION_KEY_PATH: blueclawAssertionKeyPath,
					SERVICE_TOKEN_PATH: serviceTokenPath,
					WORKSPACE_ROOT_PATH: join(runDirectory, 'workspace'),
					MIGRATION_DIRECTORY_PATH: join(repositoryRoot, '.dependency', 'blueclaw', 'migrations'),
					LOG_DIRECTORY_PATH: join(runDirectory, 'logs')
				}
			}
		);
		if (render.exitCode !== 0) {
			throw new Error(`render-company-runtime failed: ${render.stderr.toString()}`);
		}
		if (request.languageModel) reachOtherModels(runtimeConfigurationPath, request.languageModel);

		started.push(
			Bun.spawn(
				[
					join(binaryDirectory, 'internkim-capabilityd'),
					...capabilitydArgumentsForPlane({
						socketPath: capabilitySocketPath,
						blueclawWorkspacePath: join(runDirectory, 'workspace'),
						openRouterKeyPath,
						blueclawURL,
						embeddingServerURL,
						admindURL,
						chatdEndpoint: connector.url,
						serviceTokenPath,
						chatdPlatform: capabilitydPlatform,
						deviceBrowserPath: join(binaryDirectory, 'moli'),
						deviceBrowserStateDirectory: join(runDirectory, 'state', 'device-browsers'),
						fileReadPythonPath: 'python3',
						admindSocketPath: requesterSocketPath,
						relayURL: `http://127.0.0.1:${arrivalsPort}`,
						centralPlaneURL: projectURL,
						centralPlaneAppURL: environmentValue('INTERNKIM_APP_URL'),
						modelRouteListenAddress,
						pluginCheckoutsPath,
						externalServerListenAddress,
						speechServerURL: `http://127.0.0.1:${freePort()}`,
						hostAssetStorePath: join(runDirectory, 'state', 'host-assets')
					})
				],
				{ ...logsTo(join(runDirectory, 'capabilityd.log')), cwd: runDirectory, env: theBoxEnvironment() }
			)
		);
		// A unix socket is not a file Bun.file() can answer for, so this asks the
		// filesystem directly.
		await untilReady('capabilityd', async () => existsSync(capabilitySocketPath));

		const startBlueclaw = () =>
			Bun.spawn(
				[
					'runuser', '-u', 'blueclaw', '--',
					join(binaryDirectory, 'blueclaw'),
					...blueclawArgumentsForPlane({
						runtimeConfigurationPath,
						policyPath,
						acpSocketPath: blueclawACPSocketPath,
						inbound: request.inbound ?? 'acp'
					})
				],
				{
					...logsTo(join(runDirectory, 'blueclaw.log')),
					cwd: runDirectory,
					env: {
						...theBoxEnvironment(),
						BLUECLAW_BUNDLED_SKILLS_PATH: environmentValue('COMPANY_PLANE_SKILLS'),
						BLUECLAW_PLUGIN_SKILLS_PATH: pluginCheckoutsPath
					}
				}
			);
		const blueclawIsUp = (child?: ReturnType<typeof Bun.spawn>) =>
			untilReady(
				'blueclaw',
				async () => {
					const answer = await fetch(`${blueclawURL}/admin/api/health`).catch(() => null);
					return answer?.ok ?? false;
				},
				60,
				child
			);
		let blueclaw = startBlueclaw();
		started.push(blueclaw);
		await blueclawIsUp(blueclaw);

		const restartBlueclaw = async () => {
			blueclaw = await startAgain(started, blueclaw, startBlueclaw);
			await blueclawIsUp(blueclaw);
		};

		started.push(
			Bun.spawn(
				[
					join(binaryDirectory, 'internkim-admind'),
					...admindArgumentsForPlane({
						listenAddress: `127.0.0.1:${admindPort}`,
						blueclawWorkspacePath: join(runDirectory, 'workspace'),
						capabilitySocketPath,
						chatdEndpoint: connector.url,
						serviceTokenPath,
						chatdPlatform: admindPlatform,
						relayURL: `http://127.0.0.1:${arrivalsPort}`,
						blueclawURL,
						blueclawPolicyPath: policyPath,
						buzzKeySeedPath: join(runDirectory, 'secrets', 'buzz-key-seed'),
						buzzDatabaseURLPath: join(runDirectory, 'secrets', 'buzz-database-url'),
						buzzRelayKeyPath: join(runDirectory, 'secrets', 'buzz-relay-key'),
						buzzAdminCommandPath: join(binaryDirectory, 'buzz-admin'),
						buzzRelayURL: 'ws://127.0.0.1:1',
						buzzRelayPublicURL: messengerAddressOf(`plane-${runIdentifier}`, environmentValue('INTERNKIM_APP_URL')),
						buzzAccountLinksPath: join(runDirectory, 'state', 'buzz-account-links.json'),
						centralPlaneAppURL: environmentValue('INTERNKIM_APP_URL'),
						centralPlaneAgentKeyPath: agentKeyPath,
						blueclawAssertionKeyPath,
						centralPlaneProjectURL: projectURL,
						centralPlanePublishableKey: environmentValue('SUPABASE_PUBLISHABLE_KEY'),
						listenSocketPath: requesterSocketPath,
						stateDirectory: join(runDirectory, 'state'),
						databasePath: join(runDirectory, 'state', 'internkim.sqlite'),
						agentProfilePicturePath: join(repositoryRoot, 'assets', 'internkim.square.png')
					})
				],
				{ ...logsTo(join(runDirectory, 'admind.log')), cwd: runDirectory, env: theBoxEnvironment() }
			)
		);
		await untilReady('admind', async () => {
			const answer = await fetch(`${admindURL}/admin/api/health`).catch(() => null);
			return answer?.ok ?? false;
		}, 60);

		// admind reconciles the company's roster onto blueclaw as it starts, which is
		// why it starts after it. Nobody here is written by hand: they arrive the way
		// they arrive on a real box.
		await untilReady('the company roster on blueclaw', async () => {
			const policy = await fetch(`${blueclawURL}/admin/api/policy`, { headers: hostServiceHeaders(serviceToken) })
				.then((answer) => (answer.ok ? (answer.json() as Promise<{ people?: unknown[] }>) : null))
				.catch(() => null);
			return (policy?.people?.length ?? 0) >= 2;
		}, 60);

		// The relay is the ACP client, and the door a messenger connector hands an
		// inbound message to. It is started last because it opens a session against
		// blueclaw's socket, and admind has to have put the roster on blueclaw first
		// or the requester the session names resolves to nobody.
		const startRelay = () =>
			Bun.spawn(['bun', 'run', join(repositoryRoot, 'host', 'relay', 'relay.ts')], {
				...logsTo(join(runDirectory, 'relay.log')),
				cwd: runDirectory,
				env: {
					...theBoxEnvironment(),
					SUPABASE_URL: projectURL,
					SUPABASE_PUBLISHABLE_KEY: environmentValue('SUPABASE_PUBLISHABLE_KEY'),
					INTERNKIM_APP_URL: environmentValue('INTERNKIM_APP_URL'),
					MESSENGER_PLATFORM: messengerPlatform,
					AGENT_API_KEY_PATH: agentKeyPath,
					CHATD_BASE_URL: connector.url,
					HOST_SERVICE_TOKEN_PATH: serviceTokenPath,
					ADMIND_SOCKET_PATH: requesterSocketPath,
					ADMIND_BASE_URL: admindURL,
					BLUECLAW_ACP_SOCKET_PATH: blueclawACPSocketPath,
					WORKSPACE_ROOT_PATH: join(runDirectory, 'workspace'),
					RELAY_STATE_DIR: join(runDirectory, 'state', 'relay'),
					ARRIVALS_PORT: String(arrivalsPort),
					EXTERNAL_SERVERS_URL: `http://${externalServerListenAddress}/external/`
				}
			});
		// The inbound door answers 405 to anything but a POST, which is the cheapest
		// proof that this relay is listening and not somebody else's.
		const relayIsUp = () =>
			untilReady(
				'the relay',
				async () => {
					const answer = await fetch(relayInboundURL, { method: 'GET' }).catch(() => null);
					return answer?.status === 405;
				},
				60
			);
		let relay = startRelay();
		started.push(relay);
		await relayIsUp();

		const restartRelay = async () => {
			relay = await startAgain(started, relay, startRelay);
			await relayIsUp();
		};

		// A plane is not up when its processes are: it is up when it can say who works
		// here.
		await untilReady('the company directory', async () => {
			const answer = await fetch(`${admindURL}/admin/api/directory/people`, { headers: hostServiceHeaders(serviceToken) }).catch(() => null);
			if (!answer?.ok) return false;
			const document = (await answer.json()) as { people?: unknown[] };
			return (document.people?.length ?? 0) >= 2;
		}, 60);

		broughtUp = true;
		return {
			runIdentifier,
			companyID,
			admin,
			people: [
				{ email: `sample-${runIdentifier}@example.test`, name: '이샘플', memberID: company.adminMemberID },
				{ email: colleagueEmail, name: '박예시', memberID: colleagueID }
			],
			serviceToken,
			admindURL,
			blueclawURL,
			blueclawDatabaseURL,
			requesterSocketPath,
			capabilitySocketPath,
			blueclawACPSocketPath,
			relayInboundURL,
			workspaceRootPath: join(runDirectory, 'workspace'),
			connector,
			model: standInModel,
			runtimeConfigurationPath,
			messenger,
			messengerPlatform,
			restartBlueclaw,
			restartRelay,
			stop
		};
	} catch (failure) {
		await stop();
		throw failure;
	}
}
