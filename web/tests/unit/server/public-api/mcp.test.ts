import { describe, expect, test } from 'bun:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { annotationsOf, answerMCP, descriptorMetaKey, toolsOfferedTo } from '$lib/server/public-api/mcp';
import { isSeenByAModel, toolsAModelReachesWith, toolsReachableBy } from '$lib/server/public-api/catalog';
import type { CallingMember } from '$lib/server/member-request';
import type { Environment } from '$lib/server/agent-request';
import type { PublicAPIPermission } from '$lib/public-api-permission';
import { ToolOutcome } from '$lib/server/public-api/catalog/protocol';

function aMemberWhoMay(permission: PublicAPIPermission): CallingMember {
	return { permission } as CallingMember;
}

const address = new URL('https://space.example.test/api/v1/mcp');

async function anMCPClient(permission: PublicAPIPermission, environment: Environment = {}, readOnly = false): Promise<Client> {
	const connected = new Client({ name: 'unit', version: '1' });
	await connected.connect(
		new StreamableHTTPClientTransport(readOnly ? new URL(address.href + '/read-only') : address, {
			fetch: (url, options) =>
				answerMCP(new Request(url instanceof Request ? url : String(url), options), environment, aMemberWhoMay(permission), readOnly)
		})
	);
	return connected;
}

function aToolOnlyTheAPIReaches(): string {
	const hidden = toolsReachableBy('delete').find((descriptor) => !isSeenByAModel(descriptor.name));
	if (!hidden) throw new Error('the catalog hides no reachable tool from a model, so this case has nothing to hold');
	return hidden.name;
}

function schemaConstraints(schema: unknown): unknown {
	return JSON.parse(JSON.stringify(schema, (key, value) =>
		key === 'description' && typeof value === 'string' ? undefined : value
	));
}

describe('the public read-only MCP resource', () => {
	test.each(['read', 'write', 'delete'] as const)('offers the reviewed read catalog even with %s permission', async (permission) => {
		const client = await anMCPClient(permission, {}, true);
		try {
			const { tools } = await client.listTools();
			const standard = toolsAModelReachesWith('read').filter((descriptor) => descriptor.name !== 'artifact_review');
			expect(standard).toHaveLength(59);
			expect(tools.map((tool) => tool.name)).toEqual(standard.map((tool) => tool.name));
			expect(client.getServerVersion()?.name).toBe('internkim-read-only');
			for (const [index, tool] of tools.entries()) {
				expect(tool.title).toBeTruthy();
				expect(tool.annotations).toEqual({ title: tool.title, readOnlyHint: true, destructiveHint: false });
				expect(tool._meta).toBeUndefined();
				expect(schemaConstraints(tool.inputSchema)).toEqual(schemaConstraints(standard[index].inputSchema));
			}
		} finally {
			await client.close();
		}
	});

	test('rejects calls outside the published tool set before any workspace operation is dispatched', async () => {
		const client = await anMCPClient('delete', {}, true);
		try {
			for (const name of ['artifact_review', 'image_generate', 'message_send', 'schedule_create', 'task_delete', aToolOnlyTheAPIReaches()]) {
				const result = await client.callTool({ name, arguments: {} });
				expect(result.isError).toBe(true);
				expect(result.structuredContent).toEqual({ message: `no tool here goes by ${name}` });
			}
		} finally {
			await client.close();
		}
	});

	test("answers no question for the requester over the agent's own session", async () => {
		const client = await anMCPClient('delete');
		try {
			const result = await client.callTool({ name: 'message_question_answer', arguments: { messageID: 'question', optionHint: 'approve' } });
			expect(result.isError).toBe(true);
			expect(result.structuredContent).toEqual({ message: 'no tool here goes by message_question_answer' });
		} finally {
			await client.close();
		}
	});

	test('keeps screenshot review available on the existing workspace endpoint', async () => {
		const client = await anMCPClient('read');
		try {
			const { tools } = await client.listTools();
			expect(tools.some((tool) => tool.name === 'artifact_review')).toBe(true);
		} finally {
			await client.close();
		}
	});
});

describe('the tools offered over MCP', () => {
	test('are the catalog tools a model sees that the permission reaches, carrying their own descriptor', () => {
		const offered = toolsOfferedTo(aMemberWhoMay('delete'));
		const reachable = toolsAModelReachesWith('delete');

		expect(offered.map((tool) => tool.name)).toEqual(reachable.map((descriptor) => descriptor.name));
		for (const [ordinal, tool] of offered.entries()) {
			expect(tool.inputSchema as unknown).toEqual(reachable[ordinal].inputSchema);
			expect(tool.description).toBe(reachable[ordinal].description);
			expect((tool._meta as Record<string, unknown>)[descriptorMetaKey]).toEqual(reachable[ordinal]);
		}
	});

	test('shrink to what a reading token reaches', () => {
		const reading = toolsOfferedTo(aMemberWhoMay('read')).map((tool) => tool.name);
		expect(reading).toContain('task_list');
		expect(reading).not.toContain('task_add');
	});

	test('leave out a tool the catalog hides from a model, though the API still answers it', () => {
		const offered = toolsOfferedTo(aMemberWhoMay('delete')).map((tool) => tool.name);
		expect(offered).not.toContain(aToolOnlyTheAPIReaches());
	});

	test('include the data room tools a skill reads the record through', () => {
		const offered = toolsOfferedTo(aMemberWhoMay('delete')).map((tool) => tool.name);
		expect(offered).toContain('company_document_search');
		expect(offered).toContain('company_document_list');
	});
});

describe('the annotations a harness decides from', () => {
	const offered = toolsOfferedTo(aMemberWhoMay('delete'));
	const descriptors = toolsAModelReachesWith('delete');

	test('mark every tool that requires approval destructive, and no other', () => {
		expect(descriptors.some((descriptor) => descriptor.requiresApproval)).toBe(true);
		for (const [ordinal, descriptor] of descriptors.entries()) {
			expect(offered[ordinal].annotations?.destructiveHint).toBe(descriptor.requiresApproval ? true : undefined);
		}
	});

	test('mark every tool that only reads read-only, and no other', () => {
		for (const [ordinal, descriptor] of descriptors.entries()) {
			const readsOnly = descriptor.sideEffectClass === 'read' || descriptor.sideEffectClass === 'computation';
			expect(offered[ordinal].annotations?.readOnlyHint).toBe(readsOnly ? true : undefined);
		}
	});

	test('carry neither hint on a tool that writes without approval', () => {
		const writing = descriptors.find(
			(descriptor) => descriptor.sideEffectClass === 'workspace_write' && !descriptor.requiresApproval
		);
		if (!writing) throw new Error('the catalog has no unapproved workspace write to hold');
		expect(annotationsOf(writing)).toEqual({});
	});

	test('state no fact a descriptor does not', () => {
		for (const tool of offered) {
			for (const key of Object.keys(tool.annotations ?? {})) {
				expect(['readOnlyHint', 'destructiveHint']).toContain(key);
			}
		}
	});

	test('reach a client over the wire', async () => {
		const connected = await anMCPClient('delete');
		try {
			const listed = (await connected.listTools()).tools;
			expect(listed.map((tool) => tool.annotations)).toEqual(offered.map((tool) => tool.annotations));
		} finally {
			await connected.close();
		}
	});
});

describe('the MCP server on a fetch handler', () => {
	test('completes the handshake and lists its tools over Streamable HTTP', async () => {
		const connected = await anMCPClient('delete');
		try {
			const listed = (await connected.listTools()).tools;
			expect(listed.map((tool) => tool.name)).toEqual(
				toolsAModelReachesWith('delete').map((descriptor) => descriptor.name)
			);
		} finally {
			await connected.close();
		}
	});

	test('refuses a call to a tool the catalog hides from a model', async () => {
		const connected = await anMCPClient('delete');
		try {
			const answered = await connected.callTool({ name: aToolOnlyTheAPIReaches(), arguments: {} });
			expect(answered.isError).toBe(true);
		} finally {
			await connected.close();
		}
	});

	test('answers a call that broke with what broke, which a protocol error would hide from the model', async () => {
		const unreachableGateway = { GATEWAY_URL: 'http://127.0.0.1:1', GATEWAY_ADMIN_TOKEN: 'unit' };
		const connected = await anMCPClient('delete', unreachableGateway);
		try {
			const answered = await connected.callTool({ name: 'host_version_get', arguments: {} });
			expect(answered.isError).toBe(true);
			expect(answered.structuredContent).toEqual({
				error: expect.stringMatching(/^host_version_get failed: \S/)
			});
		} finally {
			await connected.close();
		}
	});
});

describe('a call the company machine answered', () => {
	const gateway = { GATEWAY_URL: 'http://gateway.example.test', GATEWAY_ADMIN_TOKEN: 'unit' };

	async function answeredWithOutcome(outcome: string) {
		const originalFetch = globalThis.fetch;
		globalThis.fetch = Object.assign(
			async () =>
				Response.json({
					status: 200,
					body: { outcome, message: 'the host refused', errorCode: 'update_method_unsupported', retryable: false, result: {} }
				}),
			{ preconnect: originalFetch.preconnect }
		);
		const connected = await anMCPClient('delete', gateway);
		try {
			return await connected.callTool({ name: 'host_version_get', arguments: {} });
		} finally {
			await connected.close();
			globalThis.fetch = originalFetch;
		}
	}

	test('is an error to the model when the host refused it, though the call was carried', async () => {
		const answered = await answeredWithOutcome(ToolOutcome.Failed);
		expect(answered.isError).toBe(true);
		expect(answered.structuredContent).toMatchObject({ errorCode: 'update_method_unsupported', retryable: false });
	});

	test('is an error for every outcome the protocol has besides success, and only then', async () => {
		for (const outcome of Object.values(ToolOutcome)) {
			expect((await answeredWithOutcome(outcome)).isError).toBe(outcome !== ToolOutcome.Succeeded);
		}
	});
});
