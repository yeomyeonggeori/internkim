import { formatCostUSD, type TaskDetail } from './runs-api';
import { toolsUsedIn, type ToolUse } from './tools-used';

export function runShareText({ taskRun, taskEvents }: TaskDetail): string {
	const lines = [
		shareLine('status', taskRun.status),
		shareLine('createdAt', taskRun.createdAt),
		shareLine('updatedAt', taskRun.updatedAt),
		shareLine('requester', taskRun.requesterDisplayName || taskRun.requesterPersonID),
		shareLine('cost', taskRun.llmCostUSD === undefined ? undefined : formatCostUSD(taskRun.llmCostUSD)),
		shareLine('prompt', taskRun.prompt),
		shareLine('result', taskRun.result),
		shareLine('failureReason', taskRun.failureReason),
		...toolsUsedIn(taskEvents).map((use) => shareLine('tool', toolUseText(use)))
	];
	return `# Task Run ${taskRun.taskRunID}\n\n${lines.filter(Boolean).join('\n')}`;
}

function toolUseText(use: ToolUse): string {
	const failures = use.failures.length === 0 ? '' : ` (failed ${use.failures.length}: ${use.failures.join('; ')})`;
	return `${use.toolName} ×${use.count}${failures}`;
}

function shareLine(label: string, value: string | undefined): string {
	const trimmedValue = value?.trim();
	return trimmedValue ? `- ${label}: ${trimmedValue}` : '';
}
