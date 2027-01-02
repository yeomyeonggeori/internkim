import { describe, expect, test } from 'bun:test';
import { answer, parseRoutedCall, serveRoutedCall } from './gateway-connector';
import { answerByteLength } from './answer-size';
import { largestMessageTheGatewayReceives } from '../../workers/connection-gateway/src/host-protocol';
import type { AdmindCall, Dispatch, PublicAPIRequest } from './forward';

const call = {
	kind: 'call' as const,
	requestID: 'r1',
	memberID: 'm1',
	capability: 'person.messenger.channels',
	body: { limit: 20 }
};

function dispatchAnswering(answer: unknown, seen: { capability?: string } = {}): Dispatch {
	return {
		serveAsset: async () => answer,
		askChatd: async (capability: string) => {
			seen.capability = capability;
			return { status: 200, body: answer };
		},
		askMaild: async () => ({ status: 200, body: null }),
		askAdmind: async () => ({ status: 200, body: null }),
		mailAccountOf: async () => null,
		invalidateMailAccount: () => {},
		tellAdmindTheDirectoryChanged: async () => ({ status: 202, body: null }),
		emailOfMember: async () => 'someone@example.com',
		messengerCredentialOf: async () => ({ kind: 'buzz-secret', secret: 'a-held-secret' }),
		forgetRefusedMessengerCredential: () => {},
		connectMessengerAccount: async () => {}
	} as unknown as Dispatch;
}

describe('parseRoutedCall', () => {
	test('takes a call naming a member and a capability', () => {
		expect(parseRoutedCall(call)).toEqual(call);
	});

	test('refuses a call missing what it needs', () => {
		expect(parseRoutedCall({ ...call, memberID: '' })).toBeNull();
		expect(parseRoutedCall({ ...call, capability: '  ' })).toBeNull();
		expect(parseRoutedCall({ ...call, kind: 'result' })).toBeNull();
		expect(parseRoutedCall('call')).toBeNull();
	});
});

describe('serveRoutedCall', () => {
	test('serves the capability as the member the gateway named', async () => {
		const seen: { capability?: string } = {};
		const result = await serveRoutedCall(call, dispatchAnswering({ channels: [] }, seen));
		expect(result).toEqual({ kind: 'result', requestID: 'r1', status: 200, body: { channels: [] } });
		expect(seen.capability).toBe('person.messenger.channels');
	});

	test('needs no credential in the body to know who is asking', async () => {
		const result = await serveRoutedCall({ ...call, body: {} }, dispatchAnswering({ channels: [] }));
		expect(result.status).toBe(200);
	});

	test('reports a capability that threw rather than dropping the caller', async () => {
		const dispatch = dispatchAnswering(null);
		const throwing = {
			...dispatch,
			askChatd: () => Promise.reject(new Error('chatd is not running'))
		} as unknown as Dispatch;
		expect(await serveRoutedCall(call, throwing)).toEqual({
			kind: 'result',
			requestID: 'r1',
			status: 500,
			body: { error: 'chatd is not running' }
		});
	});
});

describe('how large an answer may be', () => {
	const roomForRows = largestMessageTheGatewayReceives - answerByteLength(answer('r1', 200, { rows: '' }));

	test('a 10 MB answer travels whole', async () => {
		const wide = { rows: 'x'.repeat(10_000_000) };
		expect(await serveRoutedCall(call, dispatchAnswering(wide))).toEqual(answer('r1', 200, wide));
	});

	test('an answer exactly as large as the gateway receives is sent whole', async () => {
		const result = await serveRoutedCall(call, dispatchAnswering({ rows: 'x'.repeat(roomForRows) }));

		expect(result.status).toBe(200);
		expect(Buffer.byteLength(JSON.stringify(result))).toBe(largestMessageTheGatewayReceives);
	});

	test('one byte more is refused naming the gateway limit, rather than closing the socket every call shares', async () => {
		const result = await serveRoutedCall(call, dispatchAnswering({ rows: 'x'.repeat(roomForRows + 1) }));

		expect(result.status).toBe(413);
		expect(result.requestID).toBe('r1');
		expect((result.body as { error: string }).error).toBe(
			`the answer is ${largestMessageTheGatewayReceives + 1} bytes, over the ${largestMessageTheGatewayReceives} the connection gateway receives in one message`
		);
	});
});

describe('a call from the public API', () => {
	const apiCall = {
		kind: 'call' as const,
		requestID: 'r2',
		capability: 'person.api.request',
		body: {
			method: 'POST',
			path: '/tools/message_send/invoke',
			query: '',
			permission: 'write',
			requester: 'sample@example.test',
			payload: { conversationID: 'channel-1' }
		}
	};

	test('names no member on the envelope, and is taken all the same', () => {
		expect(parseRoutedCall(apiCall)).toEqual({ ...apiCall, memberID: null });
	});

	test('a member named as nothing at all is still refused', () => {
		expect(parseRoutedCall({ ...apiCall, memberID: '' })).toBeNull();
		expect(parseRoutedCall({ ...apiCall, memberID: 7 })).toBeNull();
	});

	test('is served under the requester the body names', async () => {
		const asked: { requester?: string; permission?: string; path?: string } = {};
		const dispatch = {
			...dispatchAnswering(null),
			askAdmindAPI: async (request: PublicAPIRequest) => {
				asked.requester = request.requester;
				asked.permission = request.permission;
				asked.path = request.path;
				return { status: 200, body: { invoked: true } };
			}
		};

		const result = await serveRoutedCall({ ...apiCall, memberID: null }, dispatch);

		expect(result).toEqual({ kind: 'result', requestID: 'r2', status: 200, body: { invoked: true } });
		expect(asked).toEqual({
			requester: 'sample@example.test',
			permission: 'write',
			path: '/tools/message_send/invoke'
		});
	});

	test('arriving over a member connection, it is refused whatever the body claims', async () => {
		const asked: { path?: string } = {};
		const dispatch = {
			...dispatchAnswering(null),
			askAdmindAPI: async (request: PublicAPIRequest) => {
				asked.path = request.path;
				return { status: 200, body: { invoked: true } };
			}
		};

		const result = await serveRoutedCall({ ...apiCall, memberID: 'm1' }, dispatch);

		expect(result.status).toBe(403);
		expect(asked.path).toBeUndefined();
	});

	test('anything else arriving for no member is told so rather than served as nobody', async () => {
		const result = await serveRoutedCall(
			{ ...call, memberID: null },
			dispatchAnswering({ channels: [] })
		);

		expect(result.status).toBe(400);
	});
});

describe('a picture the record asks the messenger to show', () => {
	test('arriving over a member connection, it is refused whoever the body names', async () => {
		const picture = { memberID: 'm2', object: 'company-1/person/m2/upload/1f0e' };

		const result = await serveRoutedCall({ ...call, capability: 'person.api.picture', body: picture, memberID: 'm1' }, dispatchAnswering(null));

		expect(result.status).toBe(403);
	});
});

describe('what an outside service posts through a webhook', () => {
	const post = { channelID: 'channel-1', webhookName: '배포 알림', message: '배포 끝', sendID: 'send-1' };
	const webhookCall = { kind: 'call' as const, requestID: 'r4', capability: 'webhook.post', body: post };

	test('reaches the messenger as the gateway carried it', async () => {
		const seen: { capability?: string } = {};

		const result = await serveRoutedCall({ ...webhookCall, memberID: null }, dispatchAnswering({ messageID: 'm-1' }, seen));

		expect(result).toEqual({ kind: 'result', requestID: 'r4', status: 200, body: { messageID: 'm-1' } });
		expect(seen.capability).toBe('webhook.post');
	});

	test('is let into a channel as the member who asked, with the credential the host holds', async () => {
		const asked: { capability?: string; body?: Record<string, unknown> } = {};
		const dispatch = {
			...dispatchAnswering({}),
			askChatd: async (capability: string, body: Record<string, unknown>) => {
				Object.assign(asked, { capability, body });
				return { status: 200, body: {} };
			}
		} as unknown as Dispatch;

		const result = await serveRoutedCall({ ...webhookCall, capability: 'webhook.allow', body: { memberID: 'm1', channelID: 'channel-1' }, memberID: null }, dispatch);

		expect(result.status).toBe(200);
		expect(asked).toEqual({
			capability: 'person.channel.webhooks.allow',
			body: { conversationID: 'channel-1', actor: { kind: 'buzz-secret', secret: 'a-held-secret' } }
		});
	});

	test('arriving over a member connection, it is refused, so nobody signs a message with a name of their choosing', async () => {
		const seen: { capability?: string } = {};

		const result = await serveRoutedCall({ ...webhookCall, memberID: 'm1' }, dispatchAnswering({ messageID: 'm-1' }, seen));

		expect(result.status).toBe(403);
		expect(seen.capability).toBeUndefined();
	});
});

describe('a telling the plane sends as the bot', () => {
	const telling = {
		kind: 'call' as const,
		requestID: 'r3',
		capability: 'person.message.tell',
		body: { recipientEmail: 'sample@example.test', message: '결재를 기다리는 건이 있습니다' }
	};

	test('names no member on the envelope, and is taken all the same', () => {
		expect(parseRoutedCall(telling)).toEqual({ ...telling, memberID: null });
	});

	test('is delivered to admind though the recipient holds no messenger credential', async () => {
		const calls: AdmindCall[] = [];
		const dispatch = {
			...dispatchAnswering(null),
			messengerCredentialOf: async () => null,
			askAdmindAsRequester: async (call: AdmindCall) => {
				calls.push(call);
				return { status: 200, body: { delivered: true } };
			}
		} as unknown as Dispatch;

		const result = await serveRoutedCall({ ...telling, memberID: null }, dispatch);

		expect(result).toEqual({ kind: 'result', requestID: 'r3', status: 200, body: { delivered: true } });
		expect(calls[0]?.url).toBe('http://internkim/tell/api/direct-message');
	});

	test('arriving over a member connection, it is refused rather than sent as the bot', async () => {
		const calls: AdmindCall[] = [];
		const dispatch = {
			...dispatchAnswering(null),
			askAdmindAsRequester: async (call: AdmindCall) => {
				calls.push(call);
				return { status: 200, body: { delivered: true } };
			}
		} as unknown as Dispatch;

		const result = await serveRoutedCall({ ...telling, memberID: 'm1' }, dispatch);

		expect(result.status).toBe(403);
		expect(calls).toHaveLength(0);
	});
});
