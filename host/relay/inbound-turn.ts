import { doublingDelayMilliseconds } from './failure';
import { RequestError } from '@agentclientprotocol/sdk';
import { AwaitedPrompts, directConversationType } from './awaited-prompts';
import { AgentUnreachable, sessionPlaceOf, type BlueclawACPClient, type MessageFacts, type PostToConversation } from './acp-session';
import { readInboundMessage, type InboundMessage } from './inbound-message';
import type { InboundQueue, QueuedInboundEvent } from './inbound-queue';
import type { WorkWatcher } from './tool-progress';

export type InboundTurnSettings = {
	client: BlueclawACPClient;
	queue: InboundQueue;
	postToConversation: PostToConversation;
	work?: WorkWatcher;
	waitBeforeRetrying?: (milliseconds: number) => Promise<void>;
	report?: (line: string) => void;
};

type RunningTurn = {
	eventKey: string;
	sessionPlace: string;
	finished: Promise<void>;
};

const firstRetryDelayMilliseconds = 250;
const longestRetryDelayMilliseconds = 30_000;

export class InboundTurns {
	private readonly settings: InboundTurnSettings;
	private readonly awaitedPrompts: AwaitedPrompts;
	private readonly turnsInFlight = new Map<string, RunningTurn>();
	private readonly unreachedInARow = new Map<string, number>();
	private readonly settlingDuringTurn = new Map<string, Promise<void>>();
	private readonly waitingForTheTurn = new Set<string>();
	private draining: Promise<void> = Promise.resolve();

	constructor(settings: InboundTurnSettings) {
		this.settings = settings;
		this.awaitedPrompts = new AwaitedPrompts(settings.work);
	}

	async keep(key: string, body: unknown): Promise<boolean> {
		const isNew = await this.settings.queue.keep(key, body);
		this.startDraining();
		return isNew;
	}

	startDraining(): void {
		this.draining = this.draining.then(() => this.drainOnce()).catch((failure) => {
			this.settings.report?.(`the inbound queue would not drain: ${String(failure)}`);
		});
	}

	async settled(): Promise<void> {
		await this.draining;
		const finishing = [...[...this.turnsInFlight.values()].map((running) => running.finished), ...this.settlingDuringTurn.values()];
		if (finishing.length === 0) return;
		await Promise.all(finishing);
		await this.settled();
	}

	private async drainOnce(): Promise<void> {
		for (const event of await this.settings.queue.undelivered()) {
			const inbound = readInboundMessage(event.body);
			if (!inbound) {
				await this.forget(event.key);
				this.settings.report?.(`dropped ${event.key}: it is not a message the agent can answer`);
				continue;
			}
			this.awaitedPrompts.begin(event.key, inbound);
			if (this.turnsInFlight.has(event.key) || this.settlingDuringTurn.has(event.key)) continue;
			if (this.activeTurnIn(sessionPlaceOf(inbound.addressing))) {
				this.settleDuringTheTurn(event, inbound);
				continue;
			}
			this.beginTurn(event, inbound);
		}
	}

	private activeTurnIn(sessionPlace: string): RunningTurn | undefined {
		return [...this.turnsInFlight.values()].find((running) => running.sessionPlace === sessionPlace);
	}

	private settleDuringTheTurn(event: QueuedInboundEvent, inbound: InboundMessage): void {
		if (this.waitingForTheTurn.has(event.key) || this.settlingDuringTurn.has(event.key)) return;
		const settling = this.askToSettle(event, inbound).finally(() => {
			this.settlingDuringTurn.delete(event.key);
			this.startDraining();
		});
		this.settlingDuringTurn.set(event.key, settling);
	}

	private async askToSettle(event: QueuedInboundEvent, inbound: InboundMessage): Promise<void> {
		try {
			const isSettled = await this.settings.client.settleDuringTurn(inbound.requester, inbound.addressing, inbound.message, factsOf(inbound));
			if (isSettled) {
				await this.forget(event.key);
				return;
			}
		} catch (failure) {
			this.settings.report?.(`${event.key} waits for the turn in its conversation; blueclaw did not settle it beside that turn: ${described(failure)}`);
		}
		this.waitingForTheTurn.add(event.key);
	}

	private beginTurn(event: QueuedInboundEvent, inbound: InboundMessage): void {
		this.waitingForTheTurn.delete(event.key);
		const running: RunningTurn = {
			eventKey: event.key,
			sessionPlace: sessionPlaceOf(inbound.addressing),
			finished: Promise.resolve()
		};
		this.turnsInFlight.set(event.key, running);
		running.finished = this.runTurn(event, inbound).finally(() => {
			this.turnsInFlight.delete(event.key);
			this.startDraining();
		});
	}

	private async runTurn(event: QueuedInboundEvent, inbound: InboundMessage): Promise<void> {
		try {
			await this.settings.client.ask(inbound.requester, inbound.addressing, inbound.message, factsOf(inbound));
			await this.forget(event.key);
		} catch (failure) {
			if (failure instanceof AgentUnreachable) {
				await this.waitForTheAgent(event, failure);
				return;
			}
			this.unreachedInARow.delete(event.key);
			await this.giveItAnotherGo(event, inbound, failure);
		}
	}

	private async forget(key: string): Promise<void> {
		await this.settings.queue.forget(key);
		this.unreachedInARow.delete(key);
		this.awaitedPrompts.end(key);
	}

	private async waitForTheAgent(event: QueuedInboundEvent, failure: AgentUnreachable): Promise<void> {
		const unreached = (this.unreachedInARow.get(event.key) ?? 0) + 1;
		this.unreachedInARow.set(event.key, unreached);
		this.settings.report?.(
			`${event.key} stays queued until the agent takes it (${unreached} in a row): ${failure.message}`
		);
		await this.waitBeforeRetrying(unreached);
	}

	private async giveItAnotherGo(event: QueuedInboundEvent, inbound: InboundMessage, failure: unknown): Promise<void> {
		const attempts = await this.settings.queue.recordAttempt(event.key);
		const attempted = { ...event, attempts };
		if (this.settings.queue.hasExhausted(attempted)) {
			await this.sayItFailed(inbound, described(failure));
			await this.forget(event.key);
			this.settings.report?.(
				`dropped ${event.key} after ${attempts} attempts: ${described(failure)}`
			);
			return;
		}
		this.settings.report?.(`${event.key} failed on attempt ${attempts}: ${described(failure)}`);
		await this.waitBeforeRetrying(attempts);
	}

	private async sayItFailed({ addressing }: InboundMessage, reason: string): Promise<void> {
		if (addressing.conversationType !== directConversationType) return;
		const facts = { failureNotice: { message: reason }, isRawFailure: true };
		await this.settings.postToConversation(addressing, { message: reason, facts }).catch((failure) => {
			this.settings.report?.(`the failure was not told: ${described(failure)}`);
		});
	}

	private waitBeforeRetrying(attempts: number): Promise<void> {
		const wait = this.settings.waitBeforeRetrying ?? ((milliseconds) => Bun.sleep(milliseconds));
		return wait(doublingDelayMilliseconds(attempts, firstRetryDelayMilliseconds, longestRetryDelayMilliseconds));
	}
}

function factsOf(inbound: InboundMessage): MessageFacts {
	return {
		messageID: inbound.messageID,
		replyTargetID: inbound.addressing.replyTargetID,
		isThread: inbound.addressing.isThread,
		context: inbound.context,
		answeredChoice: inbound.answeredChoice
	};
}

function described(failure: unknown): string {
	if (failure instanceof RequestError && failure.data !== undefined) {
		return `${String(failure)} ${JSON.stringify(failure.data)}`;
	}
	return String(failure);
}
