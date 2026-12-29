import { describe, expect, test } from 'bun:test';
import { agentRunLandingMessageID, menuBarLandingPathOf, type AgentRunToLand } from '../../../src/lib/menu-bar/agent-run-landing';
import { agentRunMessageIDOf, listedAgentRunMessageIDOf } from '../../../src/lib/menu-bar/agent-run-message';
import type { AgentRunRow } from '../../../src/lib/menu-bar/agent-runs';
import type { TaskEvent } from '../../../src/routes/runs/runs-api';

function run(kind: AgentRunRow['kind'], replyTargetID: string | undefined = undefined): AgentRunToLand {
	return { taskRunID: 'run-1', kind, conversationID: 'channel-1', replyTargetID };
}

function launched(sourceReference: string, name = 'agent.task_launched'): TaskEvent {
	return { name, body: JSON.stringify({ sourceReference, requesterPersonID: 'person-1' }) };
}

function replied(replyKind: string, dispatchID: string): TaskEvent {
	return { name: 'connector.reply.sent', body: JSON.stringify({ taskRunID: 'run-1', replyKind, outboxID: '', dispatchID, messageID: 'request-1', reason: '' }) };
}

const request = launched('buzz:buzz:channel-1:request-1');

describe('the message a run from the menu bar lands on', () => {
	test('is the latest answer of a finished run', () => {
		const events = [request, replied('progress', 'progress-1'), replied('success', 'answer-1'), replied('checkpoint', 'checkpoint-1'), replied('success', 'answer-2')];
		expect(agentRunMessageIDOf(run('done'), events)).toBe('answer-2');
	});

	test('is the notice that closed a failed run when no answer was sent', () => {
		expect(agentRunMessageIDOf(run('failed'), [request, replied('progress', 'progress-1'), replied('user_notice', 'notice-1')])).toBe('notice-1');
	});

	test('is the request of a finished run that sent only progress', () => {
		const events = [request, replied('progress', 'progress-1'), replied('checkpoint', 'checkpoint-1'), replied('approval_question', 'question-1')];
		expect(agentRunMessageIDOf(run('done'), events)).toBe('request-1');
	});

	test('is the request of a run still working or waiting, even after an answer', () => {
		expect(agentRunMessageIDOf(run('working'), [request, replied('success', 'answer-1')])).toBe('request-1');
		expect(agentRunMessageIDOf(run('needs_you'), [launched('buzz:buzz:channel-1:request-2', 'blueclaw.launch.origin')])).toBe('request-2');
	});

	test('is nothing for bodies and references of another shape', () => {
		const malformed: TaskEvent[] = [
			{ name: 'connector.reply.sent', body: '{not json' },
			{ name: 'connector.reply.sent', body: JSON.stringify({ replyKind: 'success' }) },
			replied('success', 'buzz:channel-1:answer-1'),
			replied('success', '')
		];
		expect(agentRunMessageIDOf(run('done'), malformed)).toBeNull();
		expect(agentRunMessageIDOf(run('working'), [launched('buzz:channel-1:request-1')])).toBeNull();
		expect(agentRunMessageIDOf(run('working'), [launched('buzz:buzz:channel-2:request-1')])).toBeNull();
		expect(agentRunMessageIDOf(run('working'), [launched('buzz:buzz:channel-1:')])).toBeNull();
		expect(agentRunMessageIDOf(run('working'), [{ name: 'agent.task_launched', body: JSON.stringify({ sourceReference: 7 }) }])).toBeNull();
		expect(agentRunMessageIDOf(run('working'), [])).toBeNull();
	});
});

describe('the message the run list alone points at', () => {
	test('is the last part of a reply target in the run conversation, in a thread or not', () => {
		expect(listedAgentRunMessageIDOf(run('done', 'buzz:channel-1:root-1'))).toBe('root-1');
		expect(listedAgentRunMessageIDOf(run('working', 'buzz:channel-1:request-1'))).toBe('request-1');
	});

	test('is nothing without a reply target of that exact shape', () => {
		expect(listedAgentRunMessageIDOf(run('done'))).toBeNull();
		expect(listedAgentRunMessageIDOf(run('done', 'buzz:channel-1'))).toBeNull();
		expect(listedAgentRunMessageIDOf(run('done', 'buzz:channel-1:root-1:extra'))).toBeNull();
		expect(listedAgentRunMessageIDOf(run('done', 'buzz:channel-2:root-1'))).toBeNull();
		expect(listedAgentRunMessageIDOf(run('done', 'buzz::root-1'))).toBeNull();
	});
});

async function quietly<Result>(work: () => Promise<Result>): Promise<Result> {
	const warn = console.warn;
	console.warn = () => {};
	try {
		return await work();
	} finally {
		console.warn = warn;
	}
}

describe('landing on a run opened from the menu bar', () => {
	test('uses what the run events say', async () => {
		expect(await agentRunLandingMessageID(run('done', 'buzz:channel-1:root-1'), async () => [request, replied('success', 'answer-1')])).toBe('answer-1');
	});

	test('falls back to the run list when the events fail, never arrive in time, or name nothing', async () => {
		const listed = run('done', 'buzz:channel-1:root-1');
		expect(await quietly(() => agentRunLandingMessageID(listed, async () => Promise.reject(new Error('offline'))))).toBe('root-1');
		expect(await agentRunLandingMessageID(listed, () => new Promise<TaskEvent[]>(() => {}), 10)).toBe('root-1');
		expect(await agentRunLandingMessageID(listed, async () => [])).toBe('root-1');
		expect(await agentRunLandingMessageID(run('done'), async () => [])).toBeNull();
	});

	test('opens the conversation at the message, or the conversation alone when none is known', async () => {
		const opening = { runInConversation: { ...run('done'), conversationID: 'channel-1' } };
		expect(await menuBarLandingPathOf(opening, 'samplecompany', async () => [replied('success', 'answer-1')], async () => 'agent-dm')).toBe('/samplecompany/messenger?channel=channel-1&message=answer-1');
		expect(await menuBarLandingPathOf(opening, 'samplecompany', async () => [], async () => 'agent-dm')).toBe('/samplecompany/messenger?channel=channel-1');
		expect(await menuBarLandingPathOf({ path: '/samplecompany/runs', runInConversation: null }, 'samplecompany', async () => [])).toBe('/samplecompany/runs');
	});

	test('opens the assistant tab at its session root for a run in the agent direct message', async () => {
		let readEventsCalls = 0;
		const readEvents = async () => {
			readEventsCalls += 1;
			return [request, replied('success', 'answer-1')];
		};

		const threaded = { runInConversation: { ...run('done', 'buzz:channel-1:root-1'), conversationID: 'channel-1' } };
		expect(await menuBarLandingPathOf(threaded, 'samplecompany', readEvents, async () => 'buzz:channel-1')).toBe('/samplecompany/assistant?session=root-1');
		expect(readEventsCalls).toBe(0);

		const withoutReplyTarget = { runInConversation: { ...run('done'), conversationID: 'channel-1' } };
		expect(await menuBarLandingPathOf(withoutReplyTarget, 'samplecompany', readEvents, async () => 'channel-1')).toBe('/samplecompany/assistant?session=request-1');
		expect(readEventsCalls).toBe(1);

		const withoutAnySession = { runInConversation: { ...run('done'), conversationID: 'channel-1' } };
		expect(await menuBarLandingPathOf(withoutAnySession, 'samplecompany', async () => [replied('success', 'answer-1')], async () => 'channel-1')).toBe('/samplecompany/assistant');
	});

	test('falls back to messenger when checking the assistant conversation fails', async () => {
		const opening = { runInConversation: { ...run('done'), conversationID: 'channel-1' } };
		const path = await quietly(() =>
			menuBarLandingPathOf(opening, 'samplecompany', async () => [replied('success', 'answer-1')], async () => Promise.reject(new Error('offline')))
		);
		expect(path).toBe('/samplecompany/messenger?channel=channel-1&message=answer-1');
	});
});
