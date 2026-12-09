import { describe, expect, test } from 'bun:test';
import { catalogBypassCallSites, catalogBypassesIn, recordedCallSites, recordedInventory } from './catalog-bypass-call-sites';

const allowedReasons: Record<string, string> = {
	auth: 'resolves who is signed in on the company computer, not an operation on the record.',
	transfer: 'moves bytes between the browser and the company computer; the operation the bytes serve is a tool.',
	live: 'a live session or presence signal that leaves nothing in the record.',
	bootstrap: 'how the browser finds the messenger relay before any tool can be called.'
};

describe('browser calls that reach the company computer around the tool catalog', () => {
	test('a bridge capability the browser asks for is a call site', () => {
		expect(catalogBypassesIn(`await callCompanyApp({ capability: 'person.memory.facts', body })`)).toEqual([
			'person.memory.facts'
		]);
		expect(catalogBypassesIn(`ask('person.channel.archive', { conversationID })`)).toEqual(['person.channel.archive']);
		expect(catalogBypassesIn(`callCompanyApp({ capability: 'directory.changed' })`)).toEqual(['directory.changed']);
	});

	test('a request to the host admin API is a call site', () => {
		expect(catalogBypassesIn(`await adminApiFetch('/runs/api/approve', { method: 'POST' })`)).toEqual([
			"adminApiFetch('/runs/api/approve')"
		]);
		expect(catalogBypassesIn("fetch(`/files/api/list?path=${path}`, { credentials: 'include' })")).toEqual([
			'fetch(`/files/api/list?path=${path}`)'
		]);
		expect(catalogBypassesIn('fetch(`${adminBaseURL}/session`)')).toEqual(['fetch(`${adminBaseURL}/session`)']);
	});

	test('a tool call and an app route are not call sites', () => {
		expect(catalogBypassesIn(`fetch(\`/api/v1/tools/\${name}/invoke\`, { method: 'POST' })`)).toEqual([]);
		expect(catalogBypassesIn(`fetch('/api/member/invite', { method: 'POST' })`)).toEqual([]);
		expect(catalogBypassesIn(`invokeTool('task_list', {})`)).toEqual([]);
	});

	test('defining the admin request is not a call site', () => {
		expect(catalogBypassesIn('export async function adminApiFetch(input: string) {}')).toEqual([]);
	});

	test('the inventory holds every call site and nothing new appears', () => {
		expect(catalogBypassCallSites()).toEqual(recordedCallSites());
	});

	test('every allowed call site names a declared reason', () => {
		const { allowed } = recordedInventory();
		for (const reason of Object.keys(allowed)) {
			expect(allowedReasons).toHaveProperty(reason);
		}
	});
});
