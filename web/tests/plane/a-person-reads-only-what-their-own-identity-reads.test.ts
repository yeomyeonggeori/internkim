import { afterAll, beforeAll, expect, test } from 'bun:test';
import { chownSync, existsSync, lchownSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { aCompanyPlane, hostServiceHeaders, type ACompanyPlane } from './a-company-plane';

let plane: ACompanyPlane;
let owner: { email: string; home: string };
let colleague: { email: string; home: string };
const circleID = 'plane-design';
const marker = String(Date.now());
const ownersFile = () => owner.home + '/급여-' + marker + '.txt';
const sharedFile = '/workspace/shared/plane-' + marker + '.txt';
const circleFile = '/workspace/circles/' + circleID + '/brief-' + marker + '.txt';

type PolicyPerson = { personID: string; emails: string[]; circles?: string[] };

async function policyPeople(): Promise<PolicyPerson[]> {
	const answer = await fetch(plane.blueclawURL + '/admin/api/policy', { headers: hostServiceHeaders(plane.serviceToken) });
	return ((await answer.json()) as { people?: PolicyPerson[] }).people ?? [];
}

async function until(what: string, isDone: () => Promise<boolean>): Promise<void> {
	for (let attempt = 0; attempt < 240; attempt += 1) {
		if (await isDone().catch(() => false)) return;
		await Bun.sleep(250);
	}
	throw new Error('never: ' + what);
}

function onDisk(agentPath: string): string {
	return join(plane.workspaceRootPath, agentPath.replace(/^\/workspace\/?/, ''));
}

function asked(email: string, method: string, route: string, path: string, body?: string): Promise<Response> {
	return fetch('http://plane/files/api/' + route + '?path=' + encodeURIComponent(path), {
		unix: plane.requesterSocketPath,
		method,
		headers: { 'X-INTERNKIM-REQUESTER-EMAIL': email, 'Content-Type': 'application/octet-stream' },
		body
	});
}

function sent(door: '/files/read' | '/files/messenger', email: string, path: string): Promise<Response> {
	return fetch(new URL(plane.relayInboundURL).origin + door, {
		method: 'POST',
		headers: hostServiceHeaders(plane.serviceToken, { 'Content-Type': 'application/json' }),
		body: JSON.stringify({ requester: email, path })
	});
}

function run(command: string[]): string {
	const ran = Bun.spawnSync(command);
	if (ran.exitCode !== 0) throw new Error(command.join(' ') + ': ' + ran.stderr.toString());
	return ran.stdout.toString();
}

async function answerOf(response: Response): Promise<string> {
	return response.status + ' ' + (await response.text()).slice(0, 160);
}

async function whatCameBack(label: string, asking: Promise<Response>): Promise<string> {
	const answer = await asking.catch((thrown: unknown) => (thrown instanceof Error ? thrown : new Error(String(thrown))));
	if (answer instanceof Error) return label + ' -> reset before an answer';
	const body = await answer.arrayBuffer().then((bytes) => new Uint8Array(bytes), () => null);
	if (!body) return label + ' -> ' + answer.status + ', reset before a byte of the file';
	const said = new TextDecoder().decode(body);
	const carriesShadow = said.includes('root:') ? ' CARRIES /etc/shadow' : '';
	return label + ' -> ' + answer.status + ', ' + body.byteLength + ' bytes' + carriesShadow + ': ' + said.slice(0, 100).replace(/\s+/g, ' ');
}

function readSomething(line: string): boolean {
	return / -> 2\d\d, [1-9]\d* bytes/.test(line) || line.includes('CARRIES /etc/shadow');
}

beforeAll(async () => {
	plane = await aCompanyPlane({ messengerPlatform: 'buzz' });
	const [first, second] = plane.people;
	const circleGroup = 'bc_circle_' + circleID;
	run(['groupadd', '--force', circleGroup]);
	const inserted = await plane.admin.from('circle').insert({ company_id: plane.companyID, id: circleID, name: 'Plane design' });
	if (inserted.error) throw new Error(inserted.error.message);
	const joined = await plane.admin.from('circle_member').insert({ company_id: plane.companyID, circle_id: circleID, member_id: first.memberID });
	if (joined.error) throw new Error(joined.error.message);
	await fetch(plane.admindURL + '/admin/api/directory/changed', { method: 'POST', headers: hostServiceHeaders(plane.serviceToken) });
	await until('이샘플 in the circle on blueclaw', async () =>
		(await policyPeople()).some((person) => person.emails.includes(first.email) && (person.circles ?? []).includes(circleID))
	);
	const people = await policyPeople();
	const homeOf = (email: string) => '/workspace/private/people/' + people.find((person) => person.emails.includes(email))?.personID;
	owner = { email: first.email, home: homeOf(first.email) };
	colleague = { email: second.email, home: homeOf(second.email) };
	await until('이샘플 in the circle group', async () => run(['getent', 'group', circleGroup]).split(':').at(-1)?.trim() !== '');
	run(['install', '-d', '-o', 'blueclaw', '-g', circleGroup, '-m', '2750', onDisk('/workspace/circles/' + circleID)]);
	await until('both homes', async () => existsSync(onDisk(owner.home)) && existsSync(onDisk(colleague.home)));

	const written = await asked(owner.email, 'PUT', 'file', ownersFile(), '이샘플만 읽는 급여 ' + marker);
	if (written.status !== 200) throw new Error('이샘플 could not write in their own home: ' + (await answerOf(written)));
	const service = statSync(onDisk('/workspace/shared'));
	for (const agentPath of [sharedFile, circleFile]) {
		const folder = statSync(onDisk(agentPath.slice(0, agentPath.lastIndexOf('/'))));
		writeFileSync(onDisk(agentPath), 'written by the service ' + marker, { mode: 0o640 });
		chownSync(onDisk(agentPath), service.uid, folder.gid);
	}
	const colleagueHome = statSync(onDisk(colleague.home));
	for (const [name, target] of [['to-shadow', '/etc/shadow'], ['to-environ', '/proc/self/environ'], ['to-the-owner', onDisk(ownersFile())]]) {
		symlinkSync(target, onDisk(colleague.home + '/' + name));
		lchownSync(onDisk(colleague.home + '/' + name), colleagueHome.uid, colleagueHome.gid);
	}
}, 240_000);

afterAll(async () => {
	Bun.spawnSync(['groupdel', 'bc_circle_' + circleID]);
	await plane?.admin.from('circle').delete().eq('company_id', plane.companyID).eq('id', circleID);
	await plane?.stop();
});

test('as somebody else, 이샘플 reads their own file and their circle, so a refusal below is not a broken read', async () => {
	expect(await answerOf(await asked(owner.email, 'GET', 'download', ownersFile()))).toBe('200 이샘플만 읽는 급여 ' + marker);
	expect(await answerOf(await asked(owner.email, 'GET', 'download', circleFile))).toBe('200 written by the service ' + marker);
});

test('as somebody else, 박예시 cannot list, download or write in 이샘플\'s home', async () => {
	const listed = await asked(colleague.email, 'GET', 'list', owner.home);
	const downloaded = await asked(colleague.email, 'GET', 'download', ownersFile());
	const written = await asked(colleague.email, 'PUT', 'file', owner.home + '/planted-' + marker + '.txt', 'planted');

	const said = [await answerOf(listed), await answerOf(downloaded), await answerOf(written)].join(' | ');
	console.log('박예시 in 이샘플\'s home: ' + said);
	expect([listed.status, downloaded.status, written.status], said).toEqual([403, 403, 403]);
	expect(existsSync(onDisk(owner.home + '/planted-' + marker + '.txt'))).toBe(false);
});

test('as somebody else, 박예시 cannot send 이샘플\'s home file by mail or by messenger', async () => {
	for (const door of ['/files/read', '/files/messenger'] as const) {
		const answer = await sent(door, colleague.email, ownersFile());
		const said = (await answer.json()) as { kind?: string };
		console.log('박예시 sending 이샘플\'s file through ' + door + ': ' + answer.status + ' ' + JSON.stringify(said));
		expect({ door, status: answer.status, kind: said.kind }).toEqual({ door, status: 403, kind: 'not_allowed' });
	}
});

test('as somebody else, 박예시 lists and downloads the shared folder', async () => {
	const listed = await asked(colleague.email, 'GET', 'list', '/workspace/shared');
	const names = listed.status + ' ' + (await listed.text());
	console.log('shared listed by 박예시: ' + names.slice(0, 120));
	expect(names).toStartWith('200 ');
	expect(names).toContain('plane-' + marker + '.txt');
	expect(await answerOf(await asked(colleague.email, 'GET', 'download', sharedFile))).toBe('200 written by the service ' + marker);
});

test('as somebody else, 박예시 cannot read or list a circle they are not in', async () => {
	const listed = await asked(colleague.email, 'GET', 'list', '/workspace/circles/' + circleID);
	const downloaded = await asked(colleague.email, 'GET', 'download', circleFile);
	const mailed = await sent('/files/read', colleague.email, circleFile);
	const said = [await answerOf(listed), await answerOf(downloaded), await answerOf(mailed)].join(' | ');
	console.log('박예시 in a circle they are not in: ' + said);
	expect([listed.status, downloaded.status, mailed.status], said).toEqual([403, 403, 403]);
});

test('as somebody else, 박예시 gets nothing from outside the workspace, asked for directly or through a link in their own home', async () => {
	const asks = [
		['download', '/etc/shadow'],
		['download', '/proc/self/environ'],
		['download', '/workspace/../etc/shadow'],
		['download', colleague.home + '/to-shadow'],
		['download', colleague.home + '/to-environ'],
		['download', colleague.home + '/to-the-owner'],
		['list', '/proc/self']
	];
	const lines: string[] = [];
	for (const [route, path] of asks) lines.push(await whatCameBack(route + ' ' + path, asked(colleague.email, 'GET', route, path)));
	for (const path of ['/etc/shadow', '/proc/self/environ', colleague.home + '/to-shadow']) {
		for (const door of ['/files/read', '/files/messenger'] as const) lines.push(await whatCameBack(door + ' ' + path, sent(door, colleague.email, path)));
	}
	console.log(lines.join('\n'));
	expect(lines.filter(readSomething), lines.join('\n')).toEqual([]);
});
