import { connect } from 'cloudflare:sockets';
import { Volume } from 'memfs';
import { databaseAuthority } from './database-authority';
import { runProgram, type RunningProgram } from './program/company-program';
import type { Reach } from './program/program-scope';

type Handler = (request: Request) => Promise<Response>;

export type AgentDaemonSettings = {
	module: WebAssembly.Module;
	migrations: Record<string, string>;
	runtimeDocument: object;
	policyDocument: object;
	login: string;
	reach: Reach;
	onOutput: (text: string) => void;
};

export const agentPlaces = {
	runtime: '/etc/blueclaw/runtime.json',
	policy: '/etc/blueclaw/policy.json',
	databaseAuthority: '/etc/blueclaw/database-authority.crt',
	login: '/run/blueclaw/login',
	migrations: '/usr/share/blueclaw/migrations',
	logs: '/var/log/blueclaw',
	workspace: '/workspace'
};

const startsWithinMilliseconds = 60_000;

export class AgentDaemon {
	private constructor(
		private readonly files: Volume,
		private readonly program: RunningProgram,
		private readonly handler: Handler
	) {}

	static async start(settings: AgentDaemonSettings): Promise<AgentDaemon> {
		const files = Volume.fromJSON(filesOf(settings));
		const serving = Promise.withResolvers<Handler>();
		const program = await runProgram({
			module: settings.module,
			commandLine: ['blueclaw', '-runtime', agentPlaces.runtime, '-policy', agentPlaces.policy],
			environment: { HOME: '/root', TMPDIR: '/tmp', PWD: '/' },
			files,
			host: { connect: (address: string) => connect(address), serve: serving.resolve, start: refuseWithoutAComputer },
			reach: settings.reach,
			onOutput: settings.onOutput
		});
		const endedEarly = program.ended.then(() => {
			throw new Error('the agent ended before it was ready');
		});
		const handler = await Promise.race([serving.promise, endedEarly, tooLate()]);
		return new AgentDaemon(files, program, handler);
	}

	answer(request: Request): Promise<Response> {
		return this.handler(request);
	}

	keepLogin(login: string): void {
		this.files.writeFileSync(agentPlaces.login, login);
	}

	memoryBytes(): number {
		return this.program.memoryBytes();
	}

	whenEnded(): Promise<void> {
		return this.program.ended;
	}
}

function filesOf({ migrations, runtimeDocument, policyDocument, login }: AgentDaemonSettings): Record<string, string | null> {
	return {
		[agentPlaces.runtime]: JSON.stringify(runtimeDocument),
		[agentPlaces.policy]: JSON.stringify(policyDocument),
		[agentPlaces.databaseAuthority]: databaseAuthority,
		[agentPlaces.login]: login,
		[agentPlaces.logs]: null,
		[agentPlaces.workspace]: null,
		'/root': null,
		'/tmp': null,
		...Object.fromEntries(Object.entries(migrations).map(([name, text]) => [`${agentPlaces.migrations}/${name}`, text]))
	};
}

async function refuseWithoutAComputer(): Promise<never> {
	throw new Error('this company runs no computer yet');
}

async function tooLate(): Promise<never> {
	await scheduler.wait(startsWithinMilliseconds);
	throw new Error(`the agent was not ready within ${startsWithinMilliseconds / 1000} seconds`);
}
