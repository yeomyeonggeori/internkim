import { DurableObject, WorkerEntrypoint } from 'cloudflare:workers';
import type { BoxPublicKeys } from './box-identity';
import type { AgentEnvironment, AgentHealth, CompanyAgent } from './company-agent';
import { isBoxClaimed } from './claim-check';
import { ComputerKeeper, type ComputerState } from './computer-keeper';

export { CompanyAgent } from './company-agent';

export type WorkerEnvironment = AgentEnvironment & {
	COMPANY_COMPUTERS: DurableObjectNamespace<CompanyComputer>;
	COMPANY_AGENTS: DurableObjectNamespace<CompanyAgent>;
};

export class CompanyComputer extends DurableObject<WorkerEnvironment> {
	private readonly keeper: ComputerKeeper;
	private lastTurn: Promise<unknown> = Promise.resolve();

	constructor(context: DurableObjectState, environment: WorkerEnvironment) {
		super(context, environment);
		if (!context.container) throw new Error('CompanyComputer runs only where a container is configured for it');
		this.keeper = new ComputerKeeper(
			context.container,
			context.storage,
			(milliseconds) => scheduler.wait(milliseconds),
			(identity) => isBoxClaimed(environment.APP_URL, identity)
		);
		void context.blockConcurrencyWhile(() => this.keeper.resumeAfterRestart());
	}

	publicKeys(): Promise<BoxPublicKeys> {
		return this.inTurn(() => this.keeper.publicKeys());
	}

	keep(): Promise<void> {
		return this.inTurn(() => this.keeper.keep());
	}

	state(): Promise<ComputerState> {
		return this.keeper.state();
	}

	remove(): Promise<void> {
		return this.inTurn(() => this.keeper.remove());
	}

	override alarm(): Promise<void> {
		return this.inTurn(() => this.keeper.upkeep());
	}

	private inTurn<Answer>(work: () => Promise<Answer>): Promise<Answer> {
		const turn = this.lastTurn.then(work, work);
		this.lastTurn = turn.catch(() => undefined);
		return turn;
	}
}

const besideTheRecord = 'oc';

export class CloudKim extends WorkerEntrypoint<WorkerEnvironment> {
	publicKeysOf(companyID: string): Promise<BoxPublicKeys> {
		return this.computerOf(companyID).publicKeys();
	}

	keepComputerOf(companyID: string): Promise<void> {
		return this.computerOf(companyID).keep();
	}

	stateOf(companyID: string): Promise<ComputerState> {
		return this.computerOf(companyID).state();
	}

	removeComputerOf(companyID: string): Promise<void> {
		return this.computerOf(companyID).remove();
	}

	agentKeysOf(companyID: string): Promise<BoxPublicKeys> {
		return this.agentOf(companyID).publicKeys();
	}

	agentHealthOf(companyID: string): Promise<AgentHealth> {
		return this.agentOf(companyID).health();
	}

	removeAgentOf(companyID: string): Promise<void> {
		return this.agentOf(companyID).remove();
	}

	private agentOf(companyID: string) {
		const agents = this.env.COMPANY_AGENTS;
		return agents.get(agents.idFromName(companyID), { locationHint: besideTheRecord });
	}

	private computerOf(companyID: string) {
		const computers = this.env.COMPANY_COMPUTERS;
		return computers.get(computers.idFromName(companyID), { locationHint: 'apac-ne' });
	}
}

export default {
	fetch: () => new Response('not found', { status: 404 })
} satisfies ExportedHandler<WorkerEnvironment>;
