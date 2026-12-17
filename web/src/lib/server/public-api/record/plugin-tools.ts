import { z } from 'zod';
import {
	pluginServerSchema,
	type PluginAcceptedTool,
	type PluginDeleteInput,
	type PluginListResult,
	type PluginResult,
	type PluginServerGetInput,
	type PluginServerGetResult,
	type PluginSetInput
} from '../catalog/plugin';
import { HintRefused, normalized, resolveHint, titleReachOf, type HintMatcher } from './hint-resolution';
import { titleNearness } from './hint-nearness';
import { refuseUnlessTheRequesterAdministers } from './people-tools';
import type { RecordContext } from './company';
import { InputRefused, TargetMissing, refusalOfPostgresError } from '../refusal';

type PluginRow = {
	id: string;
	name: string;
	version: string | null;
	repository: string;
	commit: string;
	path: string;
	servers: unknown;
	accepted_tools: unknown;
	skills: unknown;
	installed_by: string | null;
	installed_at: string;
};

const keptServersSchema = z.array(pluginServerSchema);
const keptAcceptedToolsSchema = z.array(z.object({ server: z.string(), tool: z.string(), forcedApproval: z.boolean() }));
const jsonObjectSchema = z.record(z.string(), z.unknown());
const keptToolDescriptorsSchema = z.array(z.object({ server: z.string(), tool: z.string(), descriptor: jsonObjectSchema, forcedApproval: z.boolean() }));

type KeptAcceptedTool = {
	server: string;
	tool: string;
	descriptor: Record<string, unknown>;
	originalInputSchema: Record<string, unknown>;
	forcedApproval: boolean;
};
const keptSkillsSchema = z.array(z.string());

const pluginColumns = 'id, name, version, repository, commit, path, servers, accepted_tools, skills, installed_by, installed_at';
const onlyAnAdministratorInstallsPlugins = 'only an administrator installs or deletes a plugin';

const pluginMatcher: HintMatcher<PluginRow> = {
	identifiersOf: (row) => [row.id, row.name],
	reachOf: titleReachOf((row) => row.name),
	nearnessTo: (row, hint) => titleNearness(normalized(hint), normalized(row.name))
};

export async function pluginSet(context: RecordContext, input: PluginSetInput): Promise<PluginResult> {
	refuseUnlessTheRequesterAdministers(context, 'installs a plugin');
	refuseUnlessEveryServerIsNamedOnce(input);
	refuseUnlessEveryToolIsOfAServerItLists(input);
	const { data, error } = await context.caller
		.from('company_plugin')
		.upsert(
			{
				company_id: context.companyID,
				name: input.name,
				version: input.version ?? null,
				repository: input.repository,
				commit: input.commit,
				path: input.path ?? '',
				servers: input.servers,
				accepted_tools: input.acceptedTools.map(keptAcceptedTool),
				skills: input.skills,
				installed_by: context.requesterID,
				installed_at: context.now.toISOString()
			},
			{ onConflict: 'company_id,name' }
		)
		.select(pluginColumns)
		.single<PluginRow>();
	if (error) throw refusalOfPostgresError(error, onlyAnAdministratorInstallsPlugins);
	return answeredPlugin(data);
}

export async function pluginList(context: RecordContext): Promise<PluginListResult> {
	const plugins = (await pluginRows(context)).map(answeredPlugin);
	return { count: plugins.length, plugins };
}

export async function pluginServerGet(context: RecordContext, input: PluginServerGetInput): Promise<PluginServerGetResult> {
	const [holder, another] = (await pluginRows(context)).flatMap((row) =>
		keptServersSchema
			.parse(row.servers)
			.filter((server) => server.name === input.server)
			.map((server) => ({ row, server }))
	);
	if (!holder) throw new TargetMissing(`no plugin the company installed reaches a server called ${input.server}`, 'plugin_server_not_found');
	if (another) throw new InputRefused(`both ${holder.row.name} and ${another.row.name} reach a server called ${input.server}`);
	return {
		plugin: holder.row.name,
		server: holder.server,
		acceptedTools: keptToolDescriptorsSchema
			.parse(holder.row.accepted_tools)
			.filter((accepted) => accepted.server === input.server)
			.map(({ tool, descriptor, forcedApproval }) => ({ tool, descriptorJSON: JSON.stringify(descriptor), forcedApproval }))
	};
}

export async function pluginDelete(context: RecordContext, input: PluginDeleteInput): Promise<PluginResult> {
	refuseUnlessTheRequesterAdministers(context, 'deletes a plugin');
	const plugin = await pluginOfHint(context, input.pluginHint);
	const { error } = await context.caller
		.from('company_plugin')
		.delete()
		.eq('company_id', context.companyID)
		.eq('id', plugin.id);
	if (error) throw refusalOfPostgresError(error, onlyAnAdministratorInstallsPlugins);
	return answeredPlugin(plugin);
}

function refuseUnlessEveryServerIsNamedOnce(input: PluginSetInput): void {
	const seen = new Set<string>();
	for (const server of input.servers) {
		if (seen.has(server.name)) throw new InputRefused(`the plugin names the server ${server.name} twice`);
		seen.add(server.name);
	}
}

function refuseUnlessEveryToolIsOfAServerItLists(input: PluginSetInput): void {
	const serverNames = new Set(input.servers.map((server) => server.name));
	const stray = input.acceptedTools.find((accepted) => !serverNames.has(accepted.server));
	if (stray) throw new InputRefused(`${stray.tool} was accepted from ${stray.server}, which the plugin does not list among its servers`);
}

function keptAcceptedTool(accepted: PluginAcceptedTool): KeptAcceptedTool {
	return {
		server: accepted.server,
		tool: accepted.tool,
		descriptor: jsonObjectOf(accepted.descriptorJSON, `the descriptor of ${accepted.tool}`),
		originalInputSchema: jsonObjectOf(accepted.originalInputSchemaJSON, `the original input schema of ${accepted.tool}`),
		forcedApproval: accepted.forcedApproval
	};
}

function jsonObjectOf(text: string, what: string): Record<string, unknown> {
	const parsed = jsonObjectSchema.safeParse(parsedJSONOrUndefined(text));
	if (!parsed.success) throw new InputRefused(`${what} is not a JSON object`);
	return parsed.data;
}

function parsedJSONOrUndefined(text: string): unknown {
	try {
		return JSON.parse(text);
	} catch {
		return undefined;
	}
}

async function pluginRows(context: RecordContext): Promise<PluginRow[]> {
	const { data, error } = await context.caller
		.from('company_plugin')
		.select(pluginColumns)
		.eq('company_id', context.companyID)
		.order('name')
		.returns<PluginRow[]>();
	if (error) throw refusalOfPostgresError(error);
	return data ?? [];
}

async function pluginOfHint(context: RecordContext, hint: string): Promise<PluginRow> {
	const resolution = resolveHint(hint, await pluginRows(context), pluginMatcher);
	if (resolution.outcome === 'resolved') return resolution.match;
	throw new HintRefused(
		'plugin',
		hint.trim(),
		resolution.outcome,
		resolution.candidates.map((row) => ({ id: row.id, label: row.name }))
	);
}

function answeredPlugin(row: PluginRow): PluginResult {
	return {
		pluginID: row.id,
		name: row.name,
		version: row.version,
		repository: row.repository,
		commit: row.commit,
		path: row.path,
		servers: keptServersSchema.parse(row.servers).map(({ name, url, scopes }) => ({ name, url, scopes })),
		acceptedTools: keptAcceptedToolsSchema
			.parse(row.accepted_tools)
			.map(({ server, tool, forcedApproval }) => ({ server, tool, forcedApproval })),
		skills: keptSkillsSchema.parse(row.skills),
		installedBy: row.installed_by,
		installedAt: row.installed_at
	};
}
