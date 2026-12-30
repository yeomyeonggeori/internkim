import { describe, expect, test } from 'bun:test';
import { runShareText } from '../../../src/routes/runs/run-share-text';
import { formatCostUSD, type TaskDetail, type TaskEvent } from '../../../src/routes/runs/runs-api';
import { toolsUsedIn } from '../../../src/routes/runs/tools-used';

function event(name: string, body: unknown, second: number): TaskEvent {
	return { name, body: JSON.stringify(body), createdAt: new Date(Date.UTC(2026, 5, 17, 1, 0, second)).toISOString() };
}

const events = [
	event('llm.call', { costUSD: 0.01 }, 0),
	event('tool.web_search.requested', { input: { query: '귤' } }, 1),
	event('tool.web_search.result', { output: { data: {} } }, 3),
	event('tool.image_generate.requested', {}, 4),
	event('tool.image_generate.result', { output: { content: '30초 안에 답이 없었습니다.' }, failure: { kind: 'timeout' } }, 34),
	event('tool.web_search.requested', {}, 35),
	event('tool.web_search.result', { output: { data: {} } }, 36)
];

describe('the tools a run used', () => {
	test('counts each tool once, in the order it was first used, with the time it took', () => {
		expect(toolsUsedIn(events)).toEqual([
			{ toolName: 'web_search', count: 2, runningCount: 0, failures: [], durationMS: 3000 },
			{ toolName: 'image_generate', count: 1, runningCount: 0, failures: ['30초 안에 답이 없었습니다.'], durationMS: 30000 }
		]);
	});

	test('falls back to the kind of failure when that is all a summary carries', () => {
		const summary = [event('tool.shell.requested', {}, 0), event('tool.shell.result', { failure: { kind: 'policy_blocked', code: 'denied' } }, 1)];

		expect(toolsUsedIn(summary)[0]?.failures).toEqual(['policy_blocked']);
	});

	test('a cancelled call has ended and a call without an answer has not', () => {
		const underWay = [
			event('tool.shell.requested', {}, 0),
			event('tool.shell.cancelled', {}, 1),
			event('tool.shell.requested', {}, 2)
		];

		expect(toolsUsedIn(underWay)).toEqual([{ toolName: 'shell', count: 2, runningCount: 1, failures: [], durationMS: 1000 }]);
	});
});

describe('the text a run is copied as', () => {
	const detail: TaskDetail = {
		taskRun: { taskRunID: 'task-1', status: 'completed', prompt: '요청', result: '답변', llmCostUSD: 0.0155 },
		taskEvents: events,
		contentReaders: [],
		canAskForContent: false
	};

	test('says what the page says', () => {
		const copied = runShareText(detail);

		for (const line of ['# Task Run task-1', '- prompt: 요청', '- result: 답변', '- cost: $0.0155', '- tool: web_search ×2']) {
			expect(copied).toContain(line);
		}
	});

	test('carries no tool input and no model exchange', () => {
		expect(runShareText(detail)).not.toContain('귤');
		expect(runShareText(detail)).not.toContain('llm.call');
	});
});

describe('formatCostUSD', () => {
	test('uses four decimals for sub-cent costs and two for larger', () => {
		expect(formatCostUSD(0)).toBe('$0');
		expect(formatCostUSD(0.0155)).toBe('$0.0155');
		expect(formatCostUSD(1.239)).toBe('$1.24');
	});
});
