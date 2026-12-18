import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { answerReplyKindsByPreference, launchEventNames, replySentEventName } from '../../../src/lib/menu-bar/agent-run-message';

const taskEventNames = new URL('../../../../.dependency/blueclaw/.dependency/blueprotocol/agentcontract/task_event_name.go', import.meta.url);
const hostTaskEventNames = new URL('../../../../.dependency/blueclaw/internal/task/host_task_event_names.go', import.meta.url);
const connectorRuntime = new URL('../../../../.dependency/blueclaw/internal/connectors/runtime.go', import.meta.url);

function goStringConstant(file: URL, name: string): string {
	const source = readFileSync(file, 'utf8');
	const found = source.match(new RegExp(`^\\s*(?:const\\s+)?${name}\\s*=\\s*"([^"]*)"$`, 'm'))?.[1];
	if (found === undefined) throw new Error(`${name} is not a string constant in ${file.pathname}`);
	return found;
}

describe('the menu bar reads run events by the names Blueclaw writes them under', () => {
	test('the reply a connector sent', () => {
		expect(replySentEventName).toBe(goStringConstant(taskEventNames, 'TaskEventConnectorReplySent'));
	});

	test('the launch that carries the request', () => {
		expect([...launchEventNames]).toEqual([goStringConstant(taskEventNames, 'TaskEventAgentTaskLaunched'), goStringConstant(hostTaskEventNames, 'TaskEventLaunchOrigin')]);
	});

	test('the reply kinds that answer the request', () => {
		expect(answerReplyKindsByPreference).toEqual([goStringConstant(connectorRuntime, 'connectorReplyKindSuccess'), goStringConstant(connectorRuntime, 'connectorReplyKindUserNotice')]);
	});
});
