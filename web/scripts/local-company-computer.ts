import { createHash } from 'node:crypto';
import { getPublicKey } from 'nostr-tools/pure';
import type { ServerWebSocket } from 'bun';
import { BuzzAdapter } from '../../.dependency/blueclaw/chatd/src/adapters/buzz/adapter';
import { createBuzzPersonalGateway } from '../../.dependency/blueclaw/chatd/src/personal/buzz';
import { personCapabilities } from '../../.dependency/blueclaw/chatd/src/personal/capabilities';
import type { ActorCredential, PersonalGateway } from '../../.dependency/blueclaw/chatd/src/personal/gateway';
import { pingFrame, pongFrame } from '../../workers/connection-gateway/src/host-protocol';
import { controlPlane } from '../src/lib/server/control-plane';
import { LocalProcesses, startPinnedMessengerRelay } from '../tests/support/pinned-messenger-relay';
import { projectURL, serviceRoleKey } from '../tests/support/supabase-environment';

const gatewayPort = 8787;
const relayPort = 8790;
const relayURL = `ws://127.0.0.1:${relayPort}`;
const companySlug = 'example-co';
const relayName = 'local-company-computer';
const tokenProtocol = 'internkim.bearer.';
const agentName = '김인턴';
const readerEmail = 'member1@example.com';

type Member = { id: string; name: string; email: string };
type Person = Member & { actor: ActorCredential; externalID: string };
type CallFrame = { kind: 'call'; requestID: string; capability: string; body?: Record<string, unknown> };

const client = controlPlane({ projectURL, serviceRoleKey });

function actorOf(seed: string): ActorCredential & { externalID: string } {
	const secret = createHash('sha256').update(`internkim-local-company-computer:${seed}`).digest();
	return { kind: 'buzz-secret', secret: secret.toString('hex'), externalID: getPublicKey(secret) };
}

async function membersOfTheCompany(): Promise<Person[]> {
	const company = await client.from('company').select('id').eq('slug', companySlug).single();
	if (company.error) throw new Error(`the local plane has no company ${companySlug}; run supabase db reset: ${company.error.message}`);
	const members = await client.from('member').select('id, name, email').eq('company_id', company.data.id).order('joined_at');
	if (members.error) throw new Error(`the members of ${companySlug} could not be read: ${members.error.message}`);
	return members.data.map((member: Member) => {
		const { externalID, ...actor } = actorOf(member.id);
		return { ...member, actor, externalID };
	});
}

async function linkMessengerAccounts(people: Person[]): Promise<void> {
	for (const person of people) {
		const linked = await client.from('member').update({ messenger: { buzz: person.externalID } }).eq('id', person.id);
		if (linked.error) throw new Error(`${person.email} could not be linked to the messenger: ${linked.error.message}`);
	}
}

async function askTheAgent(messenger: PersonalGateway, person: Person, agent: ActorCredential, agentExternalID: string): Promise<void> {
	const withTheAgent = await messenger.ensureDirectConversation(person.actor, [agentExternalID]);
	await messenger.sendMessage(person.actor, withTheAgent.id, '이번 주 내 업무 중 늦어지는 거 있어?');
	await messenger.sendMessage(agent, withTheAgent.id, '이번 주 업무 4건 중 2건이 기한을 넘겼습니다.\n\n- **근태 정책 검토** · 기한 12월 19일\n- **12월 급여 마감** · 하위 업무 1건 남음\n\n근태 정책 검토를 금요일로 옮겨 둘까요?');
}

async function seedConversations(messenger: PersonalGateway, people: Person[], agent: ActorCredential, agentExternalID: string): Promise<void> {
	const reader = people.find((person) => person.email === readerEmail) ?? people[0];
	const colleagues = people.filter((person) => person !== reader);
	for (const person of people) await askTheAgent(messenger, person, agent, agentExternalID);
	const plaza = await messenger.createChannel(reader.actor, { name: '샘플광장', visibility: 'open', memberExternalIDs: colleagues.map((person) => person.externalID) });
	await messenger.sendMessage(colleagues[0]?.actor ?? reader.actor, plaza.id, '이번 주 금요일 오후에 전체 회의가 있습니다.');
	await messenger.sendMessage(colleagues[1]?.actor ?? reader.actor, plaza.id, '회의실은 3층 큰 방입니다.');
	if (!colleagues[1]) return;
	const direct = await messenger.ensureDirectConversation(colleagues[1].actor, [reader.externalID]);
	await messenger.sendMessage(colleagues[1].actor, direct.id, '내일 회의 10시 맞죠?');
}

function userIDOfToken(token: string): string {
	const payload = token.split('.')[1] ?? '';
	const claims: { sub?: unknown } = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
	return typeof claims.sub === 'string' ? claims.sub : '';
}

async function personSignedInAs(token: string, people: Person[]): Promise<Person | undefined> {
	const member = await client.from('member').select('id').eq('user_id', userIDOfToken(token)).eq('status', 'active').limit(1).maybeSingle();
	return people.find((person) => person.id === member.data?.id);
}

async function answerCall(messenger: PersonalGateway, person: Person, call: CallFrame, agentExternalID: string): Promise<{ status: number; body: unknown }> {
	if (call.capability === 'person.buzz.claim') return { status: 200, body: { secretHex: person.actor.secret } };
	if (call.capability === 'person.buzz.relay') return { status: 200, body: { relayURL } };
	if (call.capability === 'person.people.list') return { status: 200, body: { agentExternalID, people: [{ externalID: agentExternalID, name: agentName }] } };
	const capability = personCapabilities[call.capability];
	if (!capability) return { status: 503, body: { error: `the local company computer does not answer ${call.capability}` } };
	try {
		const answered = await capability(messenger, { ...call.body, actor: person.actor }, agentExternalID);
		if (answered instanceof Response) return { status: answered.status, body: await answered.json().catch(() => ({})) };
		return { status: 200, body: answered };
	} catch (error) {
		console.warn(`${call.capability} failed`, error);
		return { status: 500, body: { error: String(error) } };
	}
}

function serveTheBrowsers(messenger: PersonalGateway, people: Person[], agentExternalID: string): void {
	Bun.serve<{ person: Person }>({
		port: gatewayPort,
		hostname: '127.0.0.1',
		fetch: async (request, server) => {
			const offered = request.headers.get('sec-websocket-protocol') ?? '';
			const token = offered.split(',').map((protocol) => protocol.trim()).find((protocol) => protocol.startsWith(tokenProtocol));
			if (!token || !new URL(request.url).pathname.endsWith('/client')) return new Response(null, { status: 426 });
			const person = await personSignedInAs(token.slice(tokenProtocol.length), people);
			if (!person) return new Response('nobody in example-co is signed in with this token', { status: 401 });
			return server.upgrade(request, { data: { person }, headers: { 'Sec-WebSocket-Protocol': token } }) ? undefined : new Response(null, { status: 400 });
		},
		websocket: {
			open: (socket) => {
				socket.send(JSON.stringify({ kind: 'presence', isServerConnected: true }));
			},
			message: async (socket: ServerWebSocket<{ person: Person }>, raw) => {
				const message = String(raw);
				if (message === pingFrame) {
					socket.send(pongFrame);
					return;
				}
				const call: CallFrame = JSON.parse(message);
				if (call.kind !== 'call') return;
				const { status, body } = await answerCall(messenger, socket.data.person, call, agentExternalID);
				socket.send(JSON.stringify({ kind: 'result', requestID: call.requestID, status, body }));
			}
		}
	});
}

const processes = new LocalProcesses();
const relay = await startPinnedMessengerRelay(processes, relayName, relayName, { keepsWhatItHad: true, localPort: relayPort });
process.env.CHATD_BUZZ_RELAY_URL = relayURL;
const agent = actorOf('agent');
const adapter = new BuzzAdapter({ relayURL, privateKeyHex: agent.secret, botDisplayName: agentName });
await connectTheAgent(adapter);
const messenger = createBuzzPersonalGateway(adapter, { relayURL });
const people = await membersOfTheCompany();
await linkMessengerAccounts(people);
if (!relay.hadWhatItKept) await seedConversations(messenger, people, { kind: agent.kind, secret: agent.secret }, agent.externalID);
serveTheBrowsers(messenger, people, agent.externalID);
console.log(`the local company computer answers ws://127.0.0.1:${gatewayPort} for ${people.length} people of ${companySlug}`);
async function connectTheAgent(agentAdapter: BuzzAdapter): Promise<void> {
	await Reflect.get(agentAdapter, 'relay').connect();
}

async function stopEverything(): Promise<void> {
	await processes.stop();
	process.exit(0);
}

process.on('SIGINT', stopEverything);
process.on('SIGTERM', stopEverything);
