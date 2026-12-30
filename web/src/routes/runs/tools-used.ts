import { z } from 'zod';
import { parseEventBody, type TaskEvent } from './runs-api';

export type ToolUse = {
	toolName: string;
	count: number;
	runningCount: number;
	failures: string[];
	durationMS: number;
};

type ToolCall = { toolName: string; startedAt?: string; endedAt?: string; isFinished: boolean; failure?: string };

const toolEventPattern = /^tool\.(.+)\.(requested|result|cancelled)$/;

const resultSchema = z.object({
	output: z.object({ content: z.string().optional().catch(undefined) }).nullish().catch(undefined),
	failure: z.object({ kind: z.string().optional(), message: z.string().optional() }).nullish()
});

export function toolsUsedIn(taskEvents: TaskEvent[]): ToolUse[] {
	const uses = new Map<string, ToolUse>();
	for (const call of toolCallsIn(taskEvents)) {
		uses.set(call.toolName, withCall(uses.get(call.toolName) ?? unusedTool(call.toolName), call));
	}
	return [...uses.values()];
}

function toolCallsIn(taskEvents: TaskEvent[]): ToolCall[] {
	const calls: ToolCall[] = [];
	for (const taskEvent of taskEvents) {
		const [, toolName, stage] = toolEventPattern.exec(taskEvent.name) ?? [];
		if (!toolName) continue;
		if (stage === 'requested') {
			calls.push({ toolName, startedAt: taskEvent.createdAt, isFinished: false });
			continue;
		}
		const call = calls.find((candidate) => candidate.toolName === toolName && !candidate.isFinished);
		if (!call) continue;
		call.isFinished = true;
		call.endedAt = taskEvent.createdAt;
		call.failure = failureIn(taskEvent.body);
	}
	return calls;
}

function failureIn(body: string): string | undefined {
	const result = resultSchema.safeParse(parseEventBody(body));
	if (!result.success || !result.data.failure) return undefined;
	const { failure, output } = result.data;
	return failure.message || output?.content || failure.kind || '';
}

function unusedTool(toolName: string): ToolUse {
	return { toolName, count: 0, runningCount: 0, failures: [], durationMS: 0 };
}

function withCall(use: ToolUse, call: ToolCall): ToolUse {
	return {
		toolName: use.toolName,
		count: use.count + 1,
		runningCount: use.runningCount + (call.isFinished ? 0 : 1),
		failures: call.failure === undefined ? use.failures : [...use.failures, call.failure],
		durationMS: use.durationMS + durationOf(call)
	};
}

function durationOf(call: ToolCall): number {
	const duration = Date.parse(call.endedAt ?? '') - Date.parse(call.startedAt ?? '');
	return Number.isFinite(duration) && duration > 0 ? duration : 0;
}
