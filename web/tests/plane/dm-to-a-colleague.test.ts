import { afterAll, beforeAll, expect, test } from 'bun:test';
import { aCompanyPlane, type ACompanyPlane } from './a-company-plane';
import { directMessagesDelivered, messagesPostedTo, platformOf, postsDelivered } from './a-messenger-nobody-runs';

// 이샘플 asks the agent to write to 박예시. This is the shape a member's request
// takes through the public API, and the shape that answered "sent" while
// the message left on a messenger nobody at the company reads.

let plane: ACompanyPlane;

beforeAll(async () => {
	plane = await aCompanyPlane({ messengerPlatform: 'buzz' });
}, 120_000);

afterAll(async () => {
	await plane?.stop();
});

async function askThePlaneToWrite(message: string, sender?: 'agent'): Promise<Response> {
	const [requester, recipient] = plane.people;
	// Over the requester socket, because that is the door the relay uses and the
	// only one the public API will take an asserted requester from.
	return fetch(`http://plane/api/v1/tools/message_send/invoke`, {
		unix: plane.requesterSocketPath,
		method: 'POST',
		headers: {
			'Content-Type': 'application/json',
			'X-INTERNKIM-REQUESTER-EMAIL': requester.email,
			'X-INTERNKIM-REQUESTER-PERMISSION': 'write'
		},
		body: JSON.stringify({
			input: {
				targetType: 'directMessage',
				personHint: recipient.name,
				message,
				sender
			}
		})
	});
}

test('a direct message leaves on the messenger this company runs', async () => {
	const marker = `평면 점검 ${Date.now()}`;
	const answer = await askThePlaneToWrite(marker);
	// A status on its own sends the reader to a log. The plane says why it
	// refused, so the assertion carries what it said.
	expect(answer.status, `the plane refused: ${await answer.clone().text()}`).toBe(200);

	const wentToTheWrongMessenger = postsDelivered(plane.messenger);
	expect(
		wentToTheWrongMessenger,
		`the message went to the messenger nobody runs at ${plane.messenger.url}, not to ${plane.messengerPlatform}. ` +
			`capabilityd decides this with --chatd-platform and --chatd-endpoint`
	).toHaveLength(0);

	const delivered = directMessagesDelivered(plane.connector);
	expect(
		delivered.length,
		`nothing reached the messenger connector at all.\n` +
			`  it saw: ${JSON.stringify(plane.connector.pathsCalled())}\n` +
			`  the plane answered: ${await answer.clone().text()}`
	).toBeGreaterThan(0);
	expect(delivered.map(platformOf)).toContain(plane.messengerPlatform);
	expect(
		delivered.some((call) => JSON.stringify(call.body ?? '').includes(marker)),
		'the connector was called but the message was not the one that was written'
	).toBe(true);
});

test('a direct message asked for under the agent\'s name is posted by the agent', async () => {
	const marker = `김인턴 이름 점검 ${Date.now()}`;
	const answer = await askThePlaneToWrite(marker, 'agent');
	expect(answer.status, `the plane refused: ${await answer.clone().text()}`).toBe(200);

	expect(messagesPostedTo(plane.connector, 'buzz:direct-nobody-runs')).toContain(marker);
	expect(
		directMessagesDelivered(plane.connector).some((call) => JSON.stringify(call.body ?? '').includes(marker)),
		'the message also went out under the requester\'s name'
	).toBe(false);
});
