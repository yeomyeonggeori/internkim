import type { CompanyEvent } from '$lib/company-event';
import { onCompanyEvent } from '$lib/host-bridge';
import { bareIDOf, saidEventKind, workingEventKind } from '$lib/messenger/agent-work';
import { fetchTaskRuns, type TaskRunSummary } from '../../routes/runs/runs-api';
import { agentRunRowsOf, hasOneRequester, isAnyRunWorking, openedIDsStillListed, type AgentRunRow } from './agent-runs';
import { currentStepOf } from './agent-steps';
import { keepOpenedRuns, readOpenedRuns } from './opened-runs';

export type AgentRunsState = 'loading' | 'listed' | 'unavailable';

const runListLimit = 100;
const rereadAtMostEveryMilliseconds = 5_000;
const rereadWhileWorkingMilliseconds = 30_000;

class MenuBarAgentRuns {
	state = $state<AgentRunsState>('loading');
	private runs = $state.raw<TaskRunSummary[]>([]);
	private currentSteps = $state.raw<ReadonlyMap<string, string>>(new Map());
	private openedIDs = $state.raw<ReadonlySet<string>>(new Set());
	private scope = '';
	private lastReadAt = Number.NEGATIVE_INFINITY;
	private laterRead: ReturnType<typeof setTimeout> | undefined;
	private workingRead: ReturnType<typeof setTimeout> | undefined;
	private isFollowed = false;
	private reading: Promise<void> | null = null;
	private readsForgotten = 0;

	readonly isWorking = $derived(this.state === 'listed' && isAnyRunWorking(this.runs));

	rowsAt = (now: Date): AgentRunRow[] =>
		agentRunRowsOf(this.runs, { now, openedIDs: this.openedIDs, currentSteps: this.currentSteps });

	follow = (scope: string): (() => void) => {
		this.scope = scope;
		this.isFollowed = true;
		this.openedIDs = scope ? readOpenedRuns(scope) : new Set();
		const stopEvents = onCompanyEvent(this.hear);
		void this.read();
		return () => {
			stopEvents();
			this.isFollowed = false;
			clearTimeout(this.workingRead);
			clearTimeout(this.laterRead);
			this.laterRead = undefined;
			this.forget();
		};
	};

	read = (): Promise<void> => {
		if (this.reading) return this.reading;
		const reading = this.readOnce().finally(() => {
			if (this.reading === reading) this.reading = null;
		});
		this.reading = reading;
		return reading;
	};

	markOpened = (taskRunID: string): void => {
		this.openedIDs = new Set([...this.openedIDs, taskRunID]);
		if (this.scope) keepOpenedRuns(this.scope, this.openedIDs);
	};

	private forget(): void {
		this.readsForgotten += 1;
		this.reading = null;
		this.runs = [];
		this.currentSteps = new Map();
		this.state = 'loading';
	}

	private hear = (event: CompanyEvent): void => {
		if (event.kind !== workingEventKind && event.kind !== saidEventKind) return;
		if (event.kind === workingEventKind && event.conversationID) this.followStep(bareIDOf(event.conversationID), currentStepOf(event.work));
		this.readSoon();
	};

	private followStep(conversationID: string, stepTitle: string | undefined): void {
		const steps = new Map(this.currentSteps);
		if (stepTitle) steps.set(conversationID, stepTitle);
		else steps.delete(conversationID);
		this.currentSteps = steps;
	}

	private readSoon(): void {
		if (this.laterRead) return;
		const wait = Math.max(0, this.lastReadAt + rereadAtMostEveryMilliseconds - performance.now());
		this.laterRead = setTimeout(() => {
			this.laterRead = undefined;
			void this.read();
		}, wait);
	}

	private readAgainWhileWorking(): void {
		clearTimeout(this.workingRead);
		if (!this.isFollowed || !isAnyRunWorking(this.runs)) return;
		this.workingRead = setTimeout(() => void this.read(), rereadWhileWorkingMilliseconds);
	}

	private async readOnce(): Promise<void> {
		const readsForgotten = this.readsForgotten;
		this.lastReadAt = performance.now();
		try {
			const { taskRuns } = await fetchTaskRuns({ limit: runListLimit, requester: 'me' });
			if (readsForgotten !== this.readsForgotten) return;
			this.show(taskRuns);
		} catch (failure) {
			if (readsForgotten !== this.readsForgotten) return;
			console.warn('the menu bar did not read the work given to the agent', failure);
			this.state = 'unavailable';
		} finally {
			this.readAgainWhileWorking();
		}
	}

	private show(taskRuns: TaskRunSummary[]): void {
		if (!hasOneRequester(taskRuns)) {
			console.warn('the run list held more than one requester although only the own runs were asked for');
			this.runs = [];
			this.state = 'unavailable';
			return;
		}
		this.runs = taskRuns;
		this.state = 'listed';
		this.pruneOpened(taskRuns);
	}

	private pruneOpened(taskRuns: TaskRunSummary[]): void {
		const stillListed = openedIDsStillListed(this.openedIDs, taskRuns);
		if (stillListed.size === this.openedIDs.size) return;
		this.openedIDs = stillListed;
		if (this.scope) keepOpenedRuns(this.scope, stillListed);
	}
}

export const menuBarAgentRuns = new MenuBarAgentRuns();
