import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { hostSocketURL } from '../../../host/relay/gateway-socket';
import { pingFrame, pongFrame } from '../../../workers/connection-gateway/src/host-protocol';
import type { CompanyEvent } from '../../src/lib/company-event';
import { callCompanyApp, onCompanyEvent } from '../../src/lib/host-bridge';
import { HostUnreachableError, ServerOfflineError } from '../../src/lib/host-presence';
import { addMember, controlPlane, provisionCompany, sessionForMember } from '../../src/lib/server/control-plane';
import { supabase } from '../../src/lib/supabase';
import type { HostConnection } from '../../src/lib/transfer/host-transfer';
import { claimABoxWithItsSession } from '../support/a-claimed-box';
import { startConnectionGateway } from '../support/connection-gateway';
import { LocalProcesses } from '../support/pinned-messenger-relay';
import { StandInGateway } from '../support/stand-in-gateway';
import { projectURL, publishableKey, serviceRoleKey, signingKey } from '../support/supabase-environment';

const startupMilliseconds = 120_000;
const credentials = { projectURL, publishableKey, serviceRoleKey, signingKey };
const client = controlPlane(credentials);
const slug = `stand-in-gateway-${Date.now()}`;
const processes = new LocalProcesses();
const standIn = new StandInGateway();

let companyID = '';
let computerToken = '';
let member = { id: '' };
let realURL = '';

type Gateway = { url: string; browser: HostConnection };

const gateways: Record<string, () => Gateway> = {
	'the stand-in': () => ({ url: standIn.url, browser: standIn.connectionOf(member) }),
	'the real gateway': () => ({ url: realURL, browser: { call: callCompanyApp, listen: onCompanyEvent } })
};

async function openTheWebAppAs(memberID: string): Promise<void> {
	const plane = JSON.stringify({ projectURL, publishableKey, gatewayURL: realURL });
	Reflect.set(globalThis, 'document', { getElementById: () => ({ textContent: plane }), addEventListener: () => undefined });
	const { accessToken } = await sessionForMember(credentials, memberID);
	const { error } = await supabase().auth.setSession({ access_token: accessToken, refresh_token: 'unused' });
	if (error) throw new Error(`the web app would not sign the member in: ${error.message}`);
}

async function companyComputerOn(gatewayURL: string): Promise<{ heard: unknown[]; say: (frame: string) => void; leave: () => void }> {
	const options = { headers: { Authorization: `Bearer ${computerToken}` } };
	const socket: WebSocket = Reflect.construct(WebSocket, [hostSocketURL(gatewayURL, companyID), options]);
	const heard: unknown[] = [];
	socket.addEventListener('message', ({ data }) => heard.push(JSON.parse(String(data))));
	await new Promise((opened, refused) => {
		socket.addEventListener('open', opened, { once: true });
		socket.addEventListener('error', refused, { once: true });
	});
	return { heard, say: (frame) => socket.send(frame), leave: () => socket.close() };
}

async function until(isSo: () => boolean): Promise<void> {
	for (let attempt = 0; attempt < 500 && !isSo(); attempt += 1) await Bun.sleep(10);
}

beforeAll(async () => {
	const provisioned = await provisionCompany(
		client,
		{ name: 'Stand-in Gateway', slug, country: 'KR', locale: 'ko', timezone: 'Asia/Seoul' },
		`${slug}-admin@example.test`
	);
	companyID = provisioned.companyID;
	computerToken = (await claimABoxWithItsSession(credentials, companyID)).session.accessToken;
	member = { id: await addMember(client, companyID, `${slug}-member@example.test`) };
	await client.from('member').update({ status: 'active' }).eq('id', member.id);
	realURL = `http://127.0.0.1:${await startConnectionGateway(processes)}`;
	await openTheWebAppAs(member.id);
}, startupMilliseconds);

afterAll(async () => {
	standIn.stop();
	await processes.stop();
	Reflect.deleteProperty(globalThis, 'document');
	const { data: members } = await client.from('member').select('user_id').eq('company_id', companyID);
	await client.from('company').delete().eq('id', companyID);
	for (const { user_id } of members ?? []) if (user_id) await client.auth.admin.deleteUser(user_id);
}, startupMilliseconds);

describe.each(Object.keys(gateways))('%s', (name) => {
	test('carries calls, events and pings, and says at once when no company computer is there', async () => {
		const { url, browser } = gateways[name]();
		await expect(browser.call({ capability: 'sample.ask' })).rejects.toBeInstanceOf(ServerOfflineError);

		const computer = await companyComputerOn(url);
		const answered = browser.call({ capability: 'sample.ask', body: { question: 1 } });
		await until(() => computer.heard.length === 1);
		expect(computer.heard).toEqual([
			{ kind: 'call', requestID: expect.any(String), memberID: member.id, capability: 'sample.ask', body: { question: 1 } }
		]);
		const [{ requestID }] = computer.heard as { requestID: string }[];
		computer.say(JSON.stringify({ kind: 'result', requestID, status: 422, body: { error: 'no' } }));
		expect(await answered).toEqual({ status: 422, body: { error: 'no' } });

		const events: CompanyEvent[] = [];
		const stopListening = browser.listen((event) => events.push(event));
		const delivered = (transferID: string, audienceMemberIDs?: string[]) =>
			computer.say(JSON.stringify({ kind: 'deliver', event: { kind: 'transfer.done', transferID }, audienceMemberIDs }));
		delivered('for-somebody-else', [crypto.randomUUID()]);
		delivered('for-the-member', [member.id]);
		delivered('for-everybody');
		await until(() => events.length === 2);
		stopListening();
		expect(events.map(({ transferID }) => transferID)).toEqual(['for-the-member', 'for-everybody']);

		computer.say(pingFrame);
		await until(() => computer.heard.length === 2);
		expect(computer.heard.at(-1)).toEqual(JSON.parse(pongFrame));
		computer.leave();
	});
});

test('the stand-in ends a call its computer left unanswered, as the web app does once it has waited long enough', async () => {
	const computer = await companyComputerOn(standIn.url);
	const cutOff = standIn.connectionOf(member).call({ capability: 'sample.ask' });
	computer.leave();

	await expect(cutOff).rejects.toBeInstanceOf(HostUnreachableError);
});
