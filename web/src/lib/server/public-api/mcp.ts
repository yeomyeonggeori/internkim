import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import type { CallToolRequest, CallToolResult, Tool, ToolAnnotations } from '@modelcontextprotocol/sdk/types.js';
import { capabilityAnsweredFilesMetaKey, capabilityDescriptorMetaKey } from './catalog/protocol';
import {
	isCalledByAnAgent,
	permissionForTool,
	toolsAConnectedClientReachesWith,
	toolsAModelReachesWith
} from '$lib/server/public-api/catalog';
import type { ToolDescriptor } from '$lib/server/public-api/catalog';
import { toolCalledByMember } from '$lib/server/public-api/tool-call';
import type { CallingMember } from '$lib/server/member-request';
import type { Environment } from '$lib/server/agent-request';
import { theAppAddressAnswering } from '$lib/server/company-host-redirect';
import type { ToolPlace } from '$lib/server/public-api/record/company';
import { filesAnsweredBy, type AnsweredFile } from '$lib/server/public-api/record/answered-files';
import { publicReadOnlyTool } from './read-only-mcp';

export { capabilityDescriptorMetaKey as descriptorMetaKey } from './catalog/protocol';

const serverInstructions =
	'These are the tools of one company on internkim, answered as the person whose token asked. ' +
	'A tool call carries the same input the public API takes and answers the same body. ' +
	'A message_send with targetType directMessage and no personHint is that person writing to the agent, ' +
	'which is how work is handed to it; message_search with scope directMessage reads the answer. ' +
	'A follow-up, or the answer to a question the agent asked, names that message in replyToMessageID. ' +
	'A file on your own computer goes into any tool that takes attachments through file_upload. ' +
	'The tools that delete are listed only when the person let this app delete, which they choose for it under ' +
	'connected apps in their settings; from here they run at once, with no second question.';

export function toolsOfferedTo(member: CallingMember): Tool[] {
	const reached = member.isConnectedClient ? toolsAConnectedClientReachesWith : toolsAModelReachesWith;
	return reached(member.permission).map(mcpToolOf);
}

const readOnlyTools = toolsAModelReachesWith('read').flatMap((descriptor) => {
	const tool = publicReadOnlyTool(mcpToolOf(descriptor));
	return tool ? [tool] : [];
});
const readOnlyToolNames = new Set(readOnlyTools.map((tool) => tool.name));

export function annotationsOf(descriptor: ToolDescriptor): ToolAnnotations {
	return {
		...(permissionForTool(descriptor) === 'read' ? { readOnlyHint: true } : {}),
		...(descriptor.requiresApproval ? { destructiveHint: true } : {})
	};
}

function mcpToolOf(descriptor: ToolDescriptor): Tool {
	return {
		name: descriptor.name,
		description: descriptor.description,
		inputSchema: descriptor.inputSchema as Tool['inputSchema'],
		annotations: annotationsOf(descriptor),
		_meta: { [capabilityDescriptorMetaKey]: descriptor }
	};
}

function toolResultOf(status: number, body: unknown, files: AnsweredFile[] = []): CallToolResult {
	return {
		content: [{ type: 'text', text: JSON.stringify(body) }, ...files.map(embeddedResourceOf)],
		structuredContent: body as CallToolResult['structuredContent'],
		isError: status >= 300
	};
}

function embeddedResourceOf(file: AnsweredFile): CallToolResult['content'][number] {
	const uri = `internkim://files/${encodeURIComponent(file.name)}`;
	if (file.bytes) {
		return { type: 'resource', resource: { uri, mimeType: file.mimeType, blob: base64Of(file.bytes) } };
	}
	return { type: 'resource', resource: { uri, mimeType: file.mimeType, text: file.text ?? '' } };
}

function base64Of(bytes: Uint8Array): string {
	let written = '';
	for (let offset = 0; offset < bytes.length; offset += 0x8000) {
		written += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
	}
	return btoa(written);
}

function keepsAnsweredFiles(meta: Record<string, unknown> | undefined): boolean {
	return meta?.[capabilityAnsweredFilesMetaKey] === 'kept';
}

function companyToolServer(place: ToolPlace, member: CallingMember, readOnly: boolean): Server {
	const server = new Server(
		{ name: readOnly ? 'internkim-read-only' : 'internkim', version: '1' },
		{ capabilities: { tools: {} }, instructions: readOnly
			? "Read-only access to the signed-in member's InternKim workspace and its connected services."
			: serverInstructions }
	);

	server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: readOnly ? readOnlyTools : toolsOfferedTo(member) }));

	server.setRequestHandler(CallToolRequestSchema, (request) => {
		if (readOnly && !readOnlyToolNames.has(request.params.name)) {
			return toolResultOf(404, { message: `no tool here goes by ${request.params.name}` });
		}
		return answerToolCall(place, member, request.params).catch((failure: unknown) =>
			toolFailureOf(request.params.name, failure));
	});

	return server;
}

async function answerToolCall(
	place: ToolPlace,
	member: CallingMember,
	call: CallToolRequest['params']
): Promise<CallToolResult> {
	if (!member.isConnectedClient && !isCalledByAnAgent(call.name)) {
		return toolResultOf(404, { message: `no tool here goes by ${call.name}` });
	}
	const answered = await toolCalledByMember(place, member, call.name, { input: call.arguments ?? {} });
	if (answered.status >= 300 || !keepsAnsweredFiles(call._meta)) {
		return toolResultOf(answered.status, answered.body);
	}
	return toolResultOf(answered.status, answered.body, await filesAnsweredBy(call.name, member, answered.body));
}

// MCP 2025-06-18, Tools §Error Handling: a tool execution error is reported in
// the result with isError, where the model reads it.
function toolFailureOf(name: string, failure: unknown): CallToolResult {
	const reason = failure instanceof Error ? failure.message : String(failure);
	console.error('mcp.tool_failed', { tool: name, reason });
	return toolResultOf(500, { error: `${name} failed: ${reason}` });
}

export async function answerMCP(
	request: Request,
	environment: Environment,
	member: CallingMember,
	readOnly = false
): Promise<Response> {
	const transport = new WebStandardStreamableHTTPServerTransport({
		sessionIdGenerator: undefined,
		enableJsonResponse: true
	});
	const appAddress = theAppAddressAnswering(environment, new URL(request.url));
	const server = companyToolServer({ environment, appAddress }, readOnly ? { ...member, permission: 'read' } : member, readOnly);
	await server.connect(transport);
	try {
		return await transport.handleRequest(request);
	} finally {
		await server.close();
	}
}
