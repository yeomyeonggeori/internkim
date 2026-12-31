import { afterAll, beforeAll, expect, test } from 'bun:test';
import { z } from 'zod';
import { aCompanyPlane, type ACompanyPlane } from './a-company-plane';

let plane: ACompanyPlane;

beforeAll(async () => {
	plane = await aCompanyPlane();
}, 180_000);

afterAll(async () => {
	await plane?.stop();
});

async function requestAsMember(
	path: string,
	memberIndex = 0,
	options: RequestInit = {}
): Promise<Response> {
	const person = plane.people[memberIndex];
	return fetch(`http://plane${path}`, {
		...options,
		unix: plane.requesterSocketPath,
		headers: {
			...(options.headers ?? {}),
			'X-INTERNKIM-REQUESTER-EMAIL': person.email,
			'X-INTERNKIM-REQUESTER-PERMISSION': 'read'
		}
	});
}

test('company learning and persona routes enforce the requester boundary', async () => {
	const spoofed = await fetch(`${plane.admindURL}/agent-learning/api/skills`, {
		headers: { 'X-INTERNKIM-REQUESTER-EMAIL': plane.people[0].email }
	});
	expect(spoofed.status).toBe(401);

	const skills = await requestAsMember('/agent-learning/api/skills?includeRetired=true');
	expect(skills.status, await skills.clone().text()).toBe(200);
	const skillDocument = (await skills.json()) as {
		settings?: { enabled?: boolean };
		skills?: unknown[];
	};
	expect(skillDocument.settings?.enabled).toBe(false);
	expect(Array.isArray(skillDocument.skills)).toBe(true);

	const settings = await requestAsMember('/agent-learning/api/settings');
	expect(settings.status, await settings.clone().text()).toBe(200);
	expect(await settings.json()).toMatchObject({ enabled: false });

	for (const path of ['/agent-learning/api/soul', '/agent-learning/api/soul/history']) {
		const soul = await requestAsMember(path);
		expect(soul.status, `${path}: ${await soul.clone().text()}`).toBe(200);
	}

	const memberSoulWrite = await requestAsMember('/agent-learning/api/soul', 1, {
		method: 'POST',
		body: '{}',
		headers: { 'Content-Type': 'application/json' }
	});
	expect(memberSoulWrite.status, 'only an administrator revises the working principles').toBe(403);

	const memberSettingsWrite = await requestAsMember('/agent-learning/api/settings', 1, {
		method: 'POST',
		body: JSON.stringify({ enabled: true, activeLimit: 20 }),
		headers: { 'Content-Type': 'application/json' }
	});
	expect(memberSettingsWrite.status).toBe(403);

	const identity = await requestAsMember('/persona/api/identity');
	expect(identity.status, await identity.clone().text()).toBe(200);
});

test('company memory facts are readable through the requester socket', async () => {
	const spoofed = await fetch(`${plane.admindURL}/memory/api/facts`, {
		headers: { 'X-INTERNKIM-REQUESTER-EMAIL': plane.people[0].email }
	});
	expect(spoofed.status).toBe(401);
	for (const memberIndex of [0, 1]) {
		const response = await requestAsMember('/memory/api/facts', memberIndex);
		expect(response.status, await response.clone().text()).toBe(200);
		expect(await response.json()).toMatchObject({ facts: [] });
	}
});

test('only an administrator reads the existing history through the public API and tool', async () => {
	const memberResponse = await requestAsMember('/api/v1/diagnostics/runs', 1);
	expect(memberResponse.status).toBe(403);
	const spoofedResponse = await fetch(`${plane.admindURL}/api/v1/diagnostics/runs`, {
		headers: { 'X-INTERNKIM-REQUESTER-EMAIL': plane.people[0].email }
	});
	expect(spoofedResponse.status).toBe(401);
	const history = await requestAsMember('/runs/api');
	expect(history.status, await history.clone().text()).toBe(200);
	const diagnostics = await requestAsMember('/api/v1/diagnostics/runs');
	expect(diagnostics.status, await diagnostics.clone().text()).toBe(200);
	const existingDocument = await history.json();
	expect(JSON.stringify(await diagnostics.json())).toBe(JSON.stringify(existingDocument));
	const toolResponse = await requestAsMember('/api/v1/tools/host_diagnostics_get/invoke', 0, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ input: { view: 'runs' } })
	});
	expect(toolResponse.status, await toolResponse.clone().text()).toBe(200);
	const answer = z.object({ outcome: z.literal('succeeded'), result: z.object({ document: z.string() }) }).parse(await toolResponse.json());
	expect(JSON.stringify(JSON.parse(answer.result.document))).toBe(JSON.stringify(existingDocument));
});

function invokeAsMember(toolName: string, input: Record<string, unknown>, memberIndex = 0): Promise<Response> {
	return requestAsMember(`/api/v1/tools/${toolName}/invoke`, memberIndex, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ input })
	});
}

test('a member lists their own runs, memory and schedules, and an administrator lists what is everyone\'s', async () => {
	const listed = z.object({ outcome: z.literal('succeeded'), result: z.object({ totalCount: z.number() }) });
	for (const [toolName, input, memberIndex] of [
		['host_run_list', {}, 1],
		['memory_fact_list', {}, 1],
		['schedule_list', {}, 1],
		['host_run_list', { scope: 'all', includeCosts: true }, 0],
		['persona_skill_list', {}, 0]
	] as const) {
		const answer = await invokeAsMember(toolName, input, memberIndex);
		const said = await answer.text();
		expect(answer.status, `${toolName}: ${said}`).toBe(200);
		expect(listed.safeParse(JSON.parse(said)).error, `${toolName}: ${said}`).toBeUndefined();
	}
	for (const [toolName, input] of [['host_run_list', { scope: 'all' }], ['persona_skill_list', {}]] as const) {
		const refused = await (await invokeAsMember(toolName, input, 1)).text();
		expect(refused, toolName).toContain('"outcome":"denied"');
	}
});
