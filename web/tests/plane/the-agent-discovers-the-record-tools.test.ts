import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { aCompanyPlane, type ACompanyPlane, hostServiceHeaders } from './a-company-plane';
import {
	aTurnStartingWork,
	changingNothingTheCheckCanRead,
	everyScriptWasAskedAndNothingElse,
	expectedChangesSchemaName,
	replyingAndFinishing,
	turnRouterSchemaName,
	turnWordsOwingOnlyTheReply,
	whatTheModelWasAsked
} from './a-model-nobody-pays-for';
import { handToTheRelay, until } from './an-inbound-message';

// The agent used to learn its record tools at deploy time, from descriptors
// stamped into runtime.json. This asks the plane whether the session the relay
// opens names a catalog instead, whether the agent calls a tool it found only
// there, and whether that call reaches the record as the person who asked.

let plane: ACompanyPlane;

beforeAll(async () => {
	plane = await aCompanyPlane({ messengerPlatform: 'buzz' });
}, 180_000);

afterEach(async () => {
	await everyScriptWasAskedAndNothingElse(plane.model);
}, 90_000);

afterAll(async () => {
	await plane?.stop();
});

type ToolInventory = {
	tools: string[];
	providerByTool: Record<string, string>;
	quarantinedProviders: { providerID: string; reason: string }[];
};

async function theToolsOfTheSessionFor(email: string): Promise<ToolInventory> {
	const answer = await fetch(
		`${plane.blueclawURL}/admin/api/tools?requester=${encodeURIComponent(email)}`,
		{ headers: hostServiceHeaders(plane.serviceToken) }
	);
	expect(answer.ok).toBe(true);
	return (await answer.json()) as ToolInventory;
}

test('the agent calls a record tool the session named, and the row lands in the record', async () => {
	const [sender] = plane.people;
	const title = `평면 점검 ${Date.now()}`;

	const request = `"${title}" 업무로 남겨줘`;
	await plane.model.decideTurn(aTurnStartingWork(request, ['task_add']));
	await plane.model.answerNext(turnRouterSchemaName, turnWordsOwingOnlyTheReply);
	await plane.model.answerNext(expectedChangesSchemaName, changingNothingTheCheckCanRead);
	await plane.model.callNext('task_add', { title, type: 'task' });
	await plane.model.callNext('reply', replyingAndFinishing('업무로 남겼습니다'));

	const asked = await handToTheRelay(plane, {
		sender: { email: sender.email, name: sender.name },
		conversationID: `conversation-catalog-${plane.runIdentifier}`,
		messageID: 'message-catalog-1',
		message: request
	});
	// The door answers once the event is on disk, so whether the tool was reached
	// is read off the record rather than off this response.
	expect(asked.status, `the relay refused the turn: ${await asked.clone().text()}`).toBe(202);

	await until(
		'no task was written under that title',
		async () => (await theTasksTitled(title)).length > 0,
		120
	).catch(async (failure: Error) => {
		throw new Error(`${failure.message}\n  the model was asked: ${await whatTheModelWasAsked(plane.model)}`);
	});

	const written = await theTasksTitled(title);
	expect(written).toHaveLength(1);
	// A record tool runs as the person who asked, and task_add makes that person
	// the participant when the call names nobody else.
	expect(await theParticipantsOf(written[0].id)).toEqual([sender.memberID]);
}, 180_000);

test('a session nobody asked for keeps the tools the running host serves', async () => {
	const inventory = await theToolsOfTheSessionFor('');
	expect(inventory.providerByTool.task_add).toBe('capabilityd');
	expect(inventory.providerByTool.message_send).toBe('capabilityd');
}, 60_000);


type SkillInventory = {
	skills: { name: string; path: string }[];
	unavailableSkills: {
		name: string;
		path: string;
		missingEnvironmentVariables: string[];
		missingToolNames?: string[];
	}[];
};

function theSkillsTheBoxCarries(): string[] {
	const shippedSkillsPath = process.env.COMPANY_PLANE_SKILLS;
	if (!shippedSkillsPath) throw new Error('COMPANY_PLANE_SKILLS is not set');
	return readdirSync(shippedSkillsPath, { withFileTypes: true })
		.filter((entry) => entry.isDirectory())
		.map((entry) => entry.name);
}

type GeneratedCatalog = {
	tools: { modelName: string; answeredBy: string }[];
};

const generatedCatalogPath = join(
	import.meta.dir,
	'..',
	'..',
	'..',
	'pkg',
	'capabilityprotocol',
	'generated',
	'capability-tools.json'
);

function theToolsTheRecordAndTheCompanyAnswer(): string[] {
	const catalog = JSON.parse(readFileSync(generatedCatalogPath, 'utf8')) as GeneratedCatalog;
	return catalog.tools
		.filter((tool) => tool.answeredBy === 'company' || tool.answeredBy === 'record')
		.map((tool) => tool.modelName);
}

test('the agent on the plane can see every skill it can run, and no other', async () => {
	const answer = await fetch(`${plane.blueclawURL}/admin/api/skills`, { headers: hostServiceHeaders(plane.serviceToken) });
	expect(answer.ok).toBe(true);
	const inventory = (await answer.json()) as SkillInventory;
	const names = inventory.skills.map((skill) => skill.name);

	for (const skillName of ['internkim-task', 'office']) {
		expect(
			names,
			`the plane shipped no ${skillName}, so the agent answers every request without it`
		).toContain(skillName);
	}
	expect(new Set(names).size, `a skill read once per instruction root is in the prompt twice`).toBe(
		names.length
	);

	expect(
		inventory.unavailableSkills.map((skill) => skill.name),
		`a plugin skill the plane cannot run is held out of the prompt, and every one it ships runs here`
	).toEqual([]);
	expect(
		[...names, ...inventory.unavailableSkills.map((skill) => skill.name)].sort(),
		`the host ships every plugin skill to the box and only the prompt is smaller, so a ` +
			`skill in neither list never reached disk`
	).toEqual(theSkillsTheBoxCarries().sort());
}, 60_000);

test('the agent on the plane registered every tool the catalog says the record or the company answers', async () => {
	const answer = await fetch(`${plane.blueclawURL}/admin/api/tools`, { headers: hostServiceHeaders(plane.serviceToken) });
	expect(answer.ok).toBe(true);
	const inventory = (await answer.json()) as ToolInventory;
	const registeredToolNames = new Set(inventory.tools);

	const missingToolNames = theToolsTheRecordAndTheCompanyAnswer().filter(
		(toolName) => !registeredToolNames.has(toolName)
	);

	expect(
		missingToolNames,
		`the plane never registered ${missingToolNames.join(', ')}. capabilityd's quarantined ` +
			`providers: ${JSON.stringify(inventory.quarantinedProviders)}`
	).toEqual([]);
}, 60_000);

async function theTasksTitled(title: string): Promise<{ id: string }[]> {
	const found = await plane.admin.from('task').select('id').eq('title', title);
	if (found.error) throw new Error(found.error.message);
	return (found.data ?? []) as { id: string }[];
}

async function theParticipantsOf(taskID: string): Promise<string[]> {
	const found = await plane.admin.from('task_participant').select('member_id').eq('task_id', taskID);
	if (found.error) throw new Error(found.error.message);
	return (found.data ?? []).map((row) => (row as { member_id: string }).member_id);
}
