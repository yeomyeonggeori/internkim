import { describe, expect, mock, test } from 'bun:test';

type HostAnswer = { status: number; body: unknown };

const asked: { capability: string; body?: Record<string, unknown> }[] = [];
let answer: () => Promise<HostAnswer> = async () => ({ status: 200, body: {} });

mock.module('../../../src/lib/host-bridge', () => ({
	callCompanyApp: async (call: { capability: string; body?: Record<string, unknown> }) => {
		asked.push(call);
		return answer();
	}
}));

const { consentCallbackOf, finishConnection, finishHandoff, sendHandoffInputs, watchHandoff } = await import('../../../src/lib/browser-handoff/handoff-api');

describe('watching a browser handoff', () => {
	test('a waiting handoff is watched with the step it asks for and the site it opened on', async () => {
		answer = async () => ({
			status: 200,
			body: { handoffID: 'handoff-1', place: 'requester', step: '거래처 포털에 로그인', app: '', signInOrigin: 'https://portal.example.com', expiresAt: '2026-09-17T00:15:00.000Z', viewport: { width: 1280, height: 800 } }
		});

		expect(await watchHandoff('handoff-1', { width: 390, height: 700 })).toEqual({
			state: 'watching',
			watch: { handoffID: 'handoff-1', place: 'browser', isTakenOver: false, step: '거래처 포털에 로그인', app: '', signInOrigin: 'https://portal.example.com', requirement: null, redirect: null, conversation: null, expiresAt: '2026-09-17T00:15:00.000Z' }
		});
		expect(asked.at(-1)).toEqual({
			capability: 'person.browser.handoff.watch',
			body: { handoffID: 'handoff-1', viewport: { width: 390, height: 700 } }
		});
	});

	test('a secret page is watched with what it asks for, and one bound nowhere a secret can be is read as no requirement', async () => {
		const requirement = { name: 'github', purpose: 'GitHub 로그인', bindingKind: 'origin', bindingTarget: 'github.com', plainFields: ['아이디'], secretFields: ['비밀번호'] };
		answer = async () => ({ status: 200, body: { handoffID: 'handoff-2', place: 'secret', step: 'GitHub 로그인', app: '', signInOrigin: '', expiresAt: '2026-09-17T00:15:00.000Z', requirement } });

		const watched = await watchHandoff('handoff-2', null);

		expect(watched).toMatchObject({
			state: 'watching',
			watch: { place: 'secret', requirement: { name: 'github', binding: { kind: 'origin', target: 'https://github.com' }, plainFields: ['아이디'], secretFields: ['비밀번호'] } }
		});

		answer = async () => ({ status: 200, body: { handoffID: 'handoff-2', place: 'secret', expiresAt: '2026-09-17T00:15:00.000Z', requirement: { ...requirement, bindingTarget: 'http://github.com' } } });
		expect(await watchHandoff('handoff-2', null)).toMatchObject({ state: 'watching', watch: { place: 'secret', requirement: null } });
	});

	test('a connection page is watched with where the person consents and what they grant, and one sending them anywhere but https is read as no requirement', async () => {
		const redirect = { plugin: 'sample-calendar', server: 'calendar', host: 'accounts.example.com', scopes: ['calendar.events'], authorizationURL: 'https://accounts.example.com/authorize?state=handoff-3' };
		answer = async () => ({ status: 200, body: { handoffID: 'handoff-3', place: 'redirect', step: 'connect calendar', app: '', signInOrigin: '', expiresAt: '2026-09-17T00:15:00.000Z', redirect } });

		expect(await watchHandoff('handoff-3', null)).toMatchObject({ state: 'watching', watch: { place: 'redirect', requirement: null, redirect } });

		answer = async () => ({ status: 200, body: { handoffID: 'handoff-3', place: 'redirect', expiresAt: '2026-09-17T00:15:00.000Z', redirect: { ...redirect, authorizationURL: 'javascript:alert(1)' } } });
		expect(await watchHandoff('handoff-3', null)).toMatchObject({ state: 'watching', watch: { place: 'redirect', redirect: null } });
	});

	test('a handoff names the conversation that asked for it, while it is open and after it ended', async () => {
		const conversation = { conversationID: 'conversation-1', threadID: 'buzz:conversation-1:message-1', isDirect: true };
		answer = async () => ({ status: 200, body: { handoffID: 'handoff-1', place: 'desktop', expiresAt: '2026-09-17T00:15:00.000Z', conversation } });
		expect(await watchHandoff('handoff-1', null)).toMatchObject({ state: 'watching', watch: { conversation } });

		answer = async () => ({ status: 404, body: { error: 'this browser hand-over is no longer open', conversation } });
		expect(await watchHandoff('handoff-1', null)).toEqual({ state: 'missing', conversation });
		expect(await finishConnection({ handoffID: 'handoff-1', outcome: 'done', code: 'code-1' })).toEqual({ ending: 'missing', conversation });
	});

	test('a finished handoff and someone else’s handoff are told apart', async () => {
		answer = async () => ({ status: 404, body: {} });
		expect(await watchHandoff('handoff-1', null)).toEqual({ state: 'missing', conversation: null });

		answer = async () => ({ status: 403, body: {} });
		expect(await watchHandoff('handoff-1', null)).toEqual({ state: 'refused' });
	});

	test('a device that could not open the browser says why', async () => {
		answer = async () => ({ status: 500, body: { error: 'the device browser at http://127.0.0.1:9230 has no open page' } });
		expect(await watchHandoff('handoff-1', null)).toEqual({
			state: 'failed',
			reason: 'the device browser at http://127.0.0.1:9230 has no open page'
		});

		answer = async () => ({ status: 502, body: 'bad gateway' });
		expect(await watchHandoff('handoff-1', null)).toEqual({ state: 'failed', reason: 'the device answered 502' });
	});

	test('an answer that is not a handoff is an error', async () => {
		answer = async () => ({ status: 200, body: { handoffID: 'handoff-1' } });

		await expect(watchHandoff('handoff-1', null)).rejects.toThrow('returned 200');
	});
});

describe('controlling and finishing a browser handoff', () => {
	test('inputs are sent to the handoff and a refusal is an error', async () => {
		answer = async () => ({ status: 200, body: { accepted: 1 } });
		await sendHandoffInputs('handoff-1', [{ type: 'reload' }]);
		expect(asked.at(-1)).toEqual({ capability: 'person.browser.handoff.input', body: { handoffID: 'handoff-1', inputs: [{ type: 'reload' }] } });

		answer = async () => ({ status: 400, body: {} });
		await expect(sendHandoffInputs('handoff-1', [{ type: 'reload' }])).rejects.toThrow('400');

		answer = async () => ({ status: 500, body: { error: 'the device browser page is closed' } });
		await expect(sendHandoffInputs('handoff-1', [{ type: 'reload' }])).rejects.toThrow('the device browser page is closed');
	});

	test('the address an authorization server sends the person back to names the handoff by its state, and ends it done only with a code', () => {
		expect(consentCallbackOf(new URLSearchParams('code=code-1&state=handoff-3&scope=calendar.events'))).toEqual({ handoffID: 'handoff-3', outcome: 'done', code: 'code-1' });
		expect(consentCallbackOf(new URLSearchParams('error=access_denied&state=handoff-3'))).toEqual({ handoffID: 'handoff-3', outcome: 'abandoned', code: '' });
		expect(consentCallbackOf(new URLSearchParams('code=code-1'))).toBeNull();
	});

	test('a connection is finished with its code, and one already ended or someone else’s is told apart from a failure', async () => {
		answer = async () => ({ status: 200, body: { status: 'done' } });
		expect(await finishConnection({ handoffID: 'handoff-3', outcome: 'done', code: 'code-1' })).toEqual({ ending: 'done', conversation: null });
		expect(asked.at(-1)).toEqual({ capability: 'person.browser.handoff.finish', body: { handoffID: 'handoff-3', outcome: 'done', code: 'code-1' } });

		await finishConnection({ handoffID: 'handoff-3', outcome: 'abandoned', code: '' });
		expect(asked.at(-1)).toEqual({ capability: 'person.browser.handoff.finish', body: { handoffID: 'handoff-3', outcome: 'abandoned' } });

		answer = async () => ({ status: 404, body: {} });
		expect(await finishConnection({ handoffID: 'handoff-3', outcome: 'done', code: 'code-1' })).toEqual({ ending: 'missing', conversation: null });
		answer = async () => ({ status: 403, body: {} });
		expect(await finishConnection({ handoffID: 'handoff-3', outcome: 'done', code: 'code-1' })).toEqual({ ending: 'refused', conversation: null });
		answer = async () => ({ status: 400, body: { error: 'a connection ends done only with the code its authorization server sent back' } });
		await expect(finishConnection({ handoffID: 'handoff-3', outcome: 'done', code: '' })).rejects.toThrow('only with the code');
	});

	test('finishing a handoff that already ended is not an error', async () => {
		answer = async () => ({ status: 404, body: {} });

		await finishHandoff('handoff-1', 'done');

		expect(asked.at(-1)).toEqual({ capability: 'person.browser.handoff.finish', body: { handoffID: 'handoff-1', outcome: 'done' } });
	});
});
