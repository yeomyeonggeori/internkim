import type { CompanyEvent } from '../company-event';

export const workingEventKind = 'agent.working';
export const saidEventKind = 'agent.said';
const answerAwaitedAtMostMilliseconds = 24 * 60 * 60_000;
export const toolStepStatuses = ['pending', 'in_progress', 'completed', 'failed'] as const;

export type ToolStepStatus = (typeof toolStepStatuses)[number];

export type ToolStep = { title: string; status: ToolStepStatus };

export type WorkReport = {
	threadID: string;
	deliveryID: string;
	requesterEmail?: string;
	steps?: ToolStep[];
	messageID?: string;
	isStillWorking?: boolean;
};

export type LiveWork = {
	key: string;
	threadID: string;
	requesterEmail?: string;
	steps: ToolStep[];
	becomingMessageID?: string;
	isStillWorking?: boolean;
};

export type ShownStep = { title: string; status: Exclude<ToolStepStatus, 'pending'> };

export type ShownWork = { key: string; steps: ShownStep[]; browserOf?: string };

const browserToolNames = new Set(['browser_read', 'browser_act']);

const awaitedWorkKey = 'awaited';

const answerAwaitedKeySuffix = ':answer';

export function bareIDOf(addressedID: string): string {
	return addressedID.slice(addressedID.lastIndexOf(':') + 1);
}

export function liveWorkAfterEvent(
	works: LiveWork[],
	event: CompanyEvent,
	conversationID: string | undefined
): LiveWork[] {
	if (!conversationID || bareIDOf(event.conversationID ?? '') !== bareIDOf(conversationID)) return works;
	const report = workReportOf(event.work);
	if (!report) return works;
	if (event.kind === workingEventKind) return worksAfterWorking(works, report);
	if (event.kind === saidEventKind) return worksAfterSaid(works, report);
	return works;
}

export function liveWorkShownIn(
	works: LiveWork[],
	threadID: string | undefined,
	loadedMessageIDs: ReadonlySet<string>
): ShownWork[] {
	if (threadID === undefined) return [];
	return worksStillShown(
		works.filter((work) => work.threadID === threadID),
		loadedMessageIDs
	);
}

export function liveWorkShownInTimeline(
	works: LiveWork[],
	openThreadID: string | undefined,
	loadedMessageIDs: ReadonlySet<string>
): ShownWork[] {
	return worksStillShown(
		works.filter((work) => work.threadID !== openThreadID),
		loadedMessageIDs
	);
}

export function withWorkAwaited(shown: ShownWork[], isAwaitingTheAgent: boolean): ShownWork[] {
	if (shown.length > 0 || !isAwaitingTheAgent) return shown;
	return [{ key: awaitedWorkKey, steps: [] }];
}

export function withSteadyFirstKey(shown: ShownWork[]): ShownWork[] {
	return shown.map((work, index) => (index === 0 ? { ...work, key: awaitedWorkKey } : work));
}

export type SessionWord = {
	id: string;
	sentAt: string;
	isMine: boolean;
	isUnsent?: boolean;
	isCheckpoint?: boolean;
	answeredMessageIDs?: readonly string[];
};

export function isAnswerAwaited(words: SessionWord[], now: number): boolean {
	const asked = words.findLast((word) => word.isMine && !word.isUnsent);
	if (!asked || answerTo(asked.id, words)) return false;
	return now - Date.parse(asked.sentAt) < answerAwaitedAtMostMilliseconds;
}

export function answerTo<Word extends SessionWord>(questionID: string, words: Word[]): Word | undefined {
	const askedAt = words.findIndex((word) => word.id === questionID);
	if (askedAt === -1) return undefined;
	return words.find((word, position) => !word.isMine && !word.isCheckpoint && lastAnsweredBy(word, position, words) >= askedAt);
}

function lastAnsweredBy(answer: SessionWord, position: number, words: SessionWord[]): number {
	const named = words.findLastIndex((word) => answer.answeredMessageIDs?.includes(word.id));
	return named === -1 ? position : named;
}

export type WorkBubble = ShownWork & { continuesAbove: boolean };

export function workBubblesFromTheBottom(works: ShownWork[]): WorkBubble[] {
	return works
		.toReversed()
		.flatMap((work) => (isWritingTheAnswer(work) ? [answerAwaitedAfter(work), { ...work, continuesAbove: false }] : [{ ...work, continuesAbove: false }]));
}

function isWritingTheAnswer(work: ShownWork): boolean {
	return work.steps.length > 0 && work.steps.every((step) => step.status !== 'in_progress');
}

function answerAwaitedAfter(work: ShownWork): WorkBubble {
	return { key: `${work.key}${answerAwaitedKeySuffix}`, steps: [], continuesAbove: true };
}

function worksStillShown(works: LiveWork[], loadedMessageIDs: ReadonlySet<string>): ShownWork[] {
	return works
		.filter((work) => !hasSaidItsLastWord(work, loadedMessageIDs))
		.map((work) => workAsShown(work, isLoaded(work, loadedMessageIDs) ? [] : work.steps));
}

function workAsShown(work: LiveWork, steps: ToolStep[]): ShownWork {
	const isBrowsing = work.requesterEmail !== undefined && steps.some((step) => browserToolNames.has(step.title));
	return { key: work.key, steps: steps.map(stepAsShown), ...(isBrowsing ? { browserOf: work.requesterEmail } : {}) };
}

function isLoaded(work: LiveWork, loadedMessageIDs: ReadonlySet<string>): boolean {
	return work.becomingMessageID !== undefined && loadedMessageIDs.has(work.becomingMessageID);
}

function hasSaidItsLastWord(work: LiveWork, loadedMessageIDs: ReadonlySet<string>): boolean {
	return isLoaded(work, loadedMessageIDs) && !work.isStillWorking;
}

function stepAsShown(step: ToolStep): ShownStep {
	return { title: step.title, status: step.status === 'pending' ? 'in_progress' : step.status };
}

function worksAfterWorking(works: LiveWork[], { deliveryID, threadID, requesterEmail, steps = [] }: WorkReport): LiveWork[] {
	const heard: LiveWork = { key: deliveryID, threadID, ...(requesterEmail ? { requesterEmail } : {}), steps };
	return worksWith(works, heard);
}

function worksWith(works: LiveWork[], latest: LiveWork): LiveWork[] {
	if (!works.some((work) => work.key === latest.key)) return [...works, latest];
	return works.map((work) => (work.key === latest.key ? latest : work));
}

function worksAfterSaid(works: LiveWork[], { deliveryID, messageID, isStillWorking = false }: WorkReport): LiveWork[] {
	const saying = works.find((work) => work.key === deliveryID);
	if (!saying) return works;
	if (messageID) return worksWith(works, { ...saying, becomingMessageID: messageID, isStillWorking });
	return isStillWorking ? works : works.filter((work) => work !== saying);
}

function workReportOf(offered: unknown): WorkReport | null {
	if (typeof offered !== 'object' || offered === null) return null;
	const { threadID, deliveryID, requesterEmail, steps, messageID, isStillWorking } = offered as Record<string, unknown>;
	if (typeof threadID !== 'string' || threadID === '' || typeof deliveryID !== 'string' || deliveryID === '') return null;
	return {
		threadID: bareIDOf(threadID),
		deliveryID,
		...(typeof requesterEmail === 'string' && requesterEmail ? { requesterEmail } : {}),
		...(Array.isArray(steps) ? { steps: steps.flatMap(toolStepOf) } : {}),
		...(typeof messageID === 'string' && messageID ? { messageID } : {}),
		...(typeof isStillWorking === 'boolean' ? { isStillWorking } : {})
	};
}

function toolStepOf(offered: unknown): ToolStep[] {
	if (typeof offered !== 'object' || offered === null) return [];
	const { title, status } = offered as Record<string, unknown>;
	if (typeof title !== 'string' || !isToolStepStatus(status)) return [];
	return [{ title, status }];
}

function isToolStepStatus(offered: unknown): offered is ToolStepStatus {
	return toolStepStatuses.some((status) => status === offered);
}
