import { describe, expect, test } from 'bun:test';
import { arrivalTeller, largestCarriedMessageBytes, type ArrivalTellerDependencies } from './arrival-telling';
import type { ArrivedMessage } from './arrived';

const arrived: ArrivedMessage = {
	conversationID: 'buzz:613e3118-2515-4918-951f-85b783c68cda',
	messageID: '5f1c0de4a7',
	authorExternalID: 'author-1',
	authorName: '이샘플',
	recipientExternalIDs: ['recipient-1', 'recipient-2'],
	preview: 'hello',
	attachmentKinds: [],
	pictureDigest: '',
	pictureContentType: ''
};

const companyMembers = new Map([
	['author-1', 'member-author'],
	['recipient-1', 'member-recipient-1'],
	['recipient-2', 'member-recipient-2'],
	['outsider-1', 'member-outsider']
]);

async function membersAmong(externalIDs: string[]): Promise<Map<string, string>> {
	const found = new Map<string, string>();
	for (const externalID of externalIDs) {
		const memberID = companyMembers.get(externalID);
		if (memberID) found.set(externalID, memberID);
	}
	return found;
}

function tellerWith(overrides: Partial<ArrivalTellerDependencies>) {
	const toldBrowsers: { conversationID: string; messageID: string; authorExternalID?: string; audienceMemberIDs: string[]; message?: Record<string, unknown> }[] = [];
	const reported: string[] = [];
	const tell = arrivalTeller({
		memberIDsOf: membersAmong,
		tellBrowsers: ({ conversationID, messageID, authorExternalID, message }, audienceMemberIDs) =>
			toldBrowsers.push({ conversationID, messageID, authorExternalID, audienceMemberIDs, ...(message && { message }) }),
		tellThoseAddressed: async () => 1,
		report: (line) => reported.push(line),
		...overrides
	});
	return { tell, toldBrowsers, reported };
}

describe('arrivalTeller', () => {
	test('tells only the browsers of the recipients and the author', async () => {
		const { tell, toldBrowsers } = tellerWith({});

		await tell(arrived);

		expect(toldBrowsers).toHaveLength(1);
		expect(toldBrowsers[0]?.conversationID).toBe(arrived.conversationID);
		expect(toldBrowsers[0]?.messageID).toBe(arrived.messageID);
		expect(toldBrowsers[0]?.authorExternalID).toBe(arrived.authorExternalID);
		expect([...(toldBrowsers[0]?.audienceMemberIDs ?? [])].sort()).toEqual(['member-author', 'member-recipient-1', 'member-recipient-2']);
	});

	test('shows the browsers the message itself when the arrival carries it', async () => {
		const { tell, toldBrowsers } = tellerWith({});
		const message = { id: arrived.messageID, body: 'hello', attachments: [] };

		await tell({ ...arrived, message });

		expect(toldBrowsers[0]?.message).toEqual(message);
	});

	test('shows the browsers only the ids when the arrival carries no message', async () => {
		const { tell, toldBrowsers } = tellerWith({});

		await tell(arrived);

		expect(toldBrowsers[0]).not.toHaveProperty('message');
	});

	test('leaves out a message too large to carry, so the browser reads the conversation instead', async () => {
		const { tell, toldBrowsers } = tellerWith({});
		const message = { id: arrived.messageID, body: 'a'.repeat(largestCarriedMessageBytes) };

		await tell({ ...arrived, message });

		expect(toldBrowsers).toHaveLength(1);
		expect(toldBrowsers[0]).not.toHaveProperty('message');
	});

	test('counts the size in bytes, as the message travels', async () => {
		const { tell, toldBrowsers } = tellerWith({});
		const message = { body: '가'.repeat(Math.ceil(largestCarriedMessageBytes / 3)) };

		await tell({ ...arrived, message });

		expect(toldBrowsers[0]).not.toHaveProperty('message');
	});

	test('tells no browser when nobody in the conversation is a member', async () => {
		const { tell, toldBrowsers } = tellerWith({ memberIDsOf: async () => new Map() });

		await tell(arrived);

		expect(toldBrowsers).toEqual([]);
	});

	test('still pushes and returns its count when the member lookup fails', async () => {
		const { tell, toldBrowsers, reported } = tellerWith({
			memberIDsOf: async () => {
				throw new Error('the record did not answer');
			},
			tellThoseAddressed: async () => 2
		});

		const told = await tell(arrived);

		expect(told).toBe(2);
		expect(toldBrowsers).toEqual([]);
		expect(reported).toEqual(['arrival not shown: the record did not answer']);
	});

	test('tells the browsers even when the push to those addressed fails', async () => {
		const { tell, toldBrowsers, reported } = tellerWith({
			tellThoseAddressed: async () => {
				throw new Error('the project did not answer');
			}
		});

		const told = await tell(arrived);

		expect(told).toBe(0);
		expect(toldBrowsers).toHaveLength(1);
		expect(reported).toEqual(['arrival not told: the project did not answer']);
	});

	test('returns how many the push told', async () => {
		const { tell } = tellerWith({ tellThoseAddressed: async () => 3 });

		expect(await tell(arrived)).toBe(3);
	});
});
