import type { CompanyEvent } from '../company-event';

export const workingEventKind = 'agent.working';
export const saidEventKind = 'agent.said';
export const liveWorkLifetimeMilliseconds = 120_000;
export const toolStepStatuses = ['pending', 'in_progress', 'completed', 'failed'] as const;

export type ToolStepStatus = (typeof toolStepStatuses)[number];

export type ToolStep = { title: string; status: ToolStepStatus };

export type WorkReport = {
	threadID: string;
	deliveryID?: string;
	promptID?: string;
	requesterEmail?: string;
	steps?: ToolStep[];
	messageID?: string;
	isStillWorking?: boolean;
};

export type LiveWork = {
	key: string;
	promptKey?: string;
	threadID: string;
	requesterEmail?: string;
	steps: ToolStep[];
	heardAt: number;
	becomingMessageID?: string;
	isStillWorking?: boolean;
};

export type ShownStep = { title: string; status: Exclude<ToolStepStatus, 'pending'> };

export type ShownWork = { key: string; steps: ShownStep[]; browserOf?: string };

const browserToolNames = new Set(['browser_read', 'browser_act']);

const promptKeyPrefix = 'prompt:';

const awaitedWorkKey = 'awaited';

const answerAwaitedKeySuffix = ':answer';

export function bareIDOf(addressedID: string): string {
	return addressedID.slice(addressedID.lastIndexOf(':') + 1);
}

export function liveWorkAfterEvent(
	works: LiveWork[],
	event: CompanyEvent,
	conversationID: string | undefined,
	now: number
): LiveWork[] {
	if (!conversationID || bareIDOf(event.conversationID ?? '') !== bareIDOf(conversationID)) return works;
	const report = workReportOf(event.work);
	if (!report) return works;
	if (event.kind === workingEventKind) return worksAfterWorking(works, report, now);
	if (event.kind === saidEventKind) return worksAfterSaid(works, report);
	return works;
}

export function liveWorkStillHeard(works: LiveWork[], now: number): LiveWork[] {
	const heard = works.filter((work) => now - work.heardAt < liveWorkLifetimeMilliseconds);
	return heard.length === works.length ? works : heard;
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

export function promptEndedBy(event: CompanyEvent, conversationID: string | undefined): string | undefined {
	if (event.kind !== saidEventKind || !conversationID || bareIDOf(event.conversationID ?? '') !== bareIDOf(conversationID)) return undefined;
	const report = workReportOf(event.work);
	return report?.promptID && !report.isStillWorking ? bareIDOf(report.promptID) : undefined;
}

export type SentToTheAgent = { id: string; sentAt: string; isMine: boolean; isUnsent: boolean };

export function isAnswerAwaited(newest: SentToTheAgent | undefined, endedPromptIDs: ReadonlySet<string>, now: number): boolean {
	if (!newest || !newest.isMine || newest.isUnsent || endedPromptIDs.has(newest.id)) return false;
	return now - Date.parse(newest.sentAt) < liveWorkLifetimeMilliseconds;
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
	const shown = works.filter((work) => !hasSaidItsLastWord(work, loadedMessageIDs));
	const threadsAtWork = new Set(shown.filter((work) => !isProvisional(work)).map((work) => work.threadID));
	return shown
		.filter((work) => !isProvisional(work) || !threadsAtWork.has(work.threadID))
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

function isProvisional(work: LiveWork): boolean {
	return work.key.startsWith(promptKeyPrefix);
}

function stepAsShown(step: ToolStep): ShownStep {
	return { title: step.title, status: step.status === 'pending' ? 'in_progress' : step.status };
}

function worksAfterWorking(works: LiveWork[], report: WorkReport, now: number): LiveWork[] {
	const key = keyOf(report);
	if (key === undefined) return works;
	const { deliveryID, threadID, requesterEmail, steps = [] } = report;
	const known = works.find((work) => work.key === key || (deliveryID === undefined && work.promptKey === key));
	if (known && deliveryID === undefined) return replaced(works, known, { ...known, heardAt: now });
	const heard: LiveWork = { key, threadID, ...(requesterEmail ? { requesterEmail } : {}), steps, heardAt: now };
	const taken = known ?? (deliveryID === undefined ? undefined : provisionalIn(works, threadID));
	if (!taken) return [...works, heard];
	return replaced(works, taken, { ...heard, ...promptCarriedBy(taken) });
}

function replaced(works: LiveWork[], former: LiveWork, latter: LiveWork): LiveWork[] {
	return works.map((work) => (work === former ? latter : work));
}

function provisionalIn(works: LiveWork[], threadID: string): LiveWork | undefined {
	return works.find((work) => isProvisional(work) && work.threadID === threadID);
}

function promptCarriedBy(work: LiveWork): { promptKey?: string } {
	const promptKey = isProvisional(work) ? work.key : work.promptKey;
	return promptKey ? { promptKey } : {};
}

function worksAfterSaid(works: LiveWork[], report: WorkReport): LiveWork[] {
	const key = keyOf(report);
	if (key === undefined) return works;
	if (report.messageID) {
		const saying = works.find((work) => work.key === key) ?? provisionalIn(works, report.threadID);
		if (!saying) return works;
		return replaced(works, saying, {
			...saying,
			...promptCarriedBy(saying),
			key,
			becomingMessageID: report.messageID,
			isStillWorking: report.isStillWorking === true
		});
	}
	if (report.isStillWorking) return works;
	return works.filter((work) => work.key !== key);
}

function keyOf(report: WorkReport): string | undefined {
	if (report.deliveryID) return report.deliveryID;
	if (report.promptID) return `${promptKeyPrefix}${report.promptID}`;
	return undefined;
}

function workReportOf(offered: unknown): WorkReport | null {
	if (typeof offered !== 'object' || offered === null) return null;
	const { threadID, deliveryID, promptID, requesterEmail, steps, messageID, isStillWorking } = offered as Record<string, unknown>;
	if (typeof threadID !== 'string' || threadID === '') return null;
	return {
		threadID: bareIDOf(threadID),
		...(typeof deliveryID === 'string' && deliveryID ? { deliveryID } : {}),
		...(typeof promptID === 'string' && promptID ? { promptID } : {}),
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
