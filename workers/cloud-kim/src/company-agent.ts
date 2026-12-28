import { DurableObject } from 'cloudflare:workers';
import { AgentDaemon } from './agent-daemon';
import { agentAddress, policyDocumentOf, runtimeDocumentOf } from './agent-documents';
import { keptBoxIdentity, type BoxPublicKeys } from './box-identity';
import { companySessionOf, openAgentStore, type CompanySession } from './company-session';
import { contentKeyOf } from './content-key';
import migrations from './programs/blueclaw-migrations.json';
import program from './programs/blueclaw.wasm';

export type AgentEnvironment = { APP_URL: string; AGENT_STORE_URL: string };

export type AgentHealth = { status: number; startedInMilliseconds: number; answeredInMilliseconds: number; memoryBytes: number; report: string };

const renewsBeforeEndMilliseconds = 10 * 60_000;
const retriesRenewalMilliseconds = 30_000;

type Awake = { daemon: AgentDaemon; startedInMilliseconds: number };

export class CompanyAgent extends DurableObject<AgentEnvironment> {
	private awake: Promise<Awake> | null = null;

	async publicKeys(): Promise<BoxPublicKeys> {
		return (await keptBoxIdentity(this.ctx.storage)).publicKeys;
	}

	async health(): Promise<AgentHealth> {
		const { daemon, startedInMilliseconds } = await this.wake();
		const askedAt = Date.now();
		const response = await daemon.answer(new Request(`${agentAddress}/admin/api/health`));
		const report = await response.text();
		return { status: response.status, startedInMilliseconds, answeredInMilliseconds: Date.now() - askedAt, memoryBytes: daemon.memoryBytes(), report };
	}

	async remove(): Promise<void> {
		await this.ctx.storage.deleteAll();
		setTimeout(() => this.ctx.abort('this company let its Cloud Kim go'));
	}

	private wake(): Promise<Awake> {
		this.awake ??= this.start().catch((failure: unknown) => {
			this.awake = null;
			throw failure;
		});
		return this.awake;
	}

	private async start(): Promise<Awake> {
		const startedAt = Date.now();
		const identity = await keptBoxIdentity(this.ctx.storage);
		const session = await this.openedSession();
		const daemon = await AgentDaemon.start({
			module: program,
			migrations,
			runtimeDocument: runtimeDocumentOf({ address: this.env.AGENT_STORE_URL, contentKey: await contentKeyOf(identity, session.sealingKey) }),
			policyDocument: policyDocumentOf(session.configuration.company),
			login: session.session.accessToken,
			reach: async () => new Response('this Cloud Kim reaches nothing yet', { status: 503 }),
			onOutput: (text) => console.log(text)
		});
		void daemon.whenEnded().finally(() => {
			this.awake = null;
		});
		void this.renewLogins(daemon, session);
		return { daemon, startedInMilliseconds: Date.now() - startedAt };
	}

	private async openedSession(): Promise<CompanySession> {
		const session = await companySessionOf(this.env.APP_URL, await keptBoxIdentity(this.ctx.storage));
		await openAgentStore(session);
		return session;
	}

	private async renewLogins(daemon: AgentDaemon, first: CompanySession): Promise<void> {
		let endsAt = first.session.expiresAt * 1000;
		while (this.awake) {
			await scheduler.wait(Math.max(retriesRenewalMilliseconds, endsAt - renewsBeforeEndMilliseconds - Date.now()));
			try {
				const renewed = await this.openedSession();
				daemon.keepLogin(renewed.session.accessToken);
				endsAt = renewed.session.expiresAt * 1000;
			} catch (failure) {
				console.error('the login to the agent store was not renewed', failure);
			}
		}
	}
}
