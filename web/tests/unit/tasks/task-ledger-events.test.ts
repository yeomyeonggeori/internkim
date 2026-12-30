import { describe, expect, test } from 'bun:test';
import { readTaskDetail } from '../../../src/routes/runs/runs-api';

const relayAnswer = {
	taskRun: {
		taskRunID: 'run-12',
		status: 'completed',
		requesterPersonID: 'person-3',
		requesterDisplayName: '박예시',
		prompt: '이번 주 회의록 정리해줘',
		result: '정리했습니다.',
		createdAt: '2026-09-01T01:00:00Z',
		updatedAt: '2026-09-01T01:04:00Z'
	},
	taskSteps: [{ taskStepID: 'step-1' }],
	taskEvents: [
		{ name: 'llm.call', body: '{"latencyMs":420,"totalTokens":900,"costUSD":0.0012}', createdAt: '2026-09-01T01:01:00Z' },
		{ name: 'tool.document_write.result', body: '{"path":"/workspace/shared/minutes.md"}' },
		{ name: 'agent.failure.tool_rejected', body: 'the tool refused' },
		{ name: 'connector.reply_sent', body: '{}' },
		{ body: 'an event with no name' },
		'not an event at all'
	]
};

describe('the ledger a run detail page renders, read out of a relay answer', () => {
	test('keeps every named event and drops what is not one', () => {
		const detail = readTaskDetail(relayAnswer);

		expect(detail.taskRun.taskRunID).toBe('run-12');
		expect(detail.taskEvents.map((taskEvent) => taskEvent.name)).toEqual([
			'llm.call',
			'tool.document_write.result',
			'agent.failure.tool_rejected',
			'connector.reply_sent'
		]);
	});

	test('says who may read the run, and nothing about it when the host is too old to say', () => {
		const reader = { personID: 'person-2', displayName: '예시 박', state: 'requested' };
		const answer = { ...relayAnswer, isViewersOwn: true, canAskForContent: false, contentReaders: [reader] };

		expect(readTaskDetail(answer)).toMatchObject({ isViewersOwn: true, canAskForContent: false, contentReaders: [reader] });
		expect(readTaskDetail(relayAnswer)).toMatchObject({ isViewersOwn: undefined, canAskForContent: false, contentReaders: [] });
		expect(readTaskDetail(relayAnswer).taskRun.isContentWithheld).toBe(false);
	});

	test('an event with no body still renders as an empty one', () => {
		const detail = readTaskDetail({ taskRun: relayAnswer.taskRun, taskEvents: [{ name: 'ask.requested' }] });

		expect(detail.taskEvents).toEqual([{ name: 'ask.requested', body: '', createdAt: undefined }]);
	});

	test('an answer with no run at all is refused rather than half-rendered', () => {
		expect(() => readTaskDetail({ taskEvents: [] })).toThrow('Task detail response was malformed');
	});
});
