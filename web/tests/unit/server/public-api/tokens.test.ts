import { describe, expect, test } from 'bun:test';
import { issueRefusal, nextUnusedName, revocationRefusal } from '$lib/server/public-api/tokens';
import { reachesPermission } from '$lib/public-api-permission';

describe('a token nobody named', () => {
	test('takes the first unused name in the ladder', () => {
		expect(nextUnusedName([])).toBe('pat-1');
		expect(nextUnusedName([{ name: 'pat-1' }, { name: 'pat-3' }])).toBe('pat-2');
		expect(nextUnusedName([{ name: 'laptop' }])).toBe('pat-1');
	});
});

describe('the rungs of the ladder', () => {
	test('reach downward and never up', () => {
		expect(reachesPermission('delete', 'write')).toBe(true);
		expect(reachesPermission('write', 'write')).toBe(true);
		expect(reachesPermission('write', 'delete')).toBe(false);
		expect(reachesPermission('read', 'write')).toBe(false);
	});
});

describe('making a token', () => {
	const caller = { permission: 'write' as const, tokenName: 'laptop', isConnectedClient: true, isAgentSession: false, connectionID: null };

	test('is allowed at or below the rung the caller holds', () => {
		expect(issueRefusal(caller, 'phone', 'write', [])).toBeNull();
		expect(issueRefusal(caller, 'phone', 'read', [])).toBeNull();
	});

	test('is refused above the caller’s rung', () => {
		expect(issueRefusal(caller, 'phone', 'delete', [])?.status).toBe(403);
	});

	test('is refused when it would replace the token making the call', () => {
		expect(issueRefusal(caller, 'laptop', 'write', [])?.status).toBe(409);
	});

	test('is refused when the name is longer than the store keeps', () => {
		expect(issueRefusal(caller, 'x'.repeat(65), 'write', [])?.status).toBe(400);
	});

	test('lets a session, which holds no token name, use any name', () => {
		expect(issueRefusal({ permission: 'delete', tokenName: '', isConnectedClient: false, isAgentSession: false, connectionID: null }, '', 'delete', [])).toBeNull();
	});

	test('is refused to the agent, which would answer its own question with it', () => {
		const agent = { permission: 'delete' as const, tokenName: '', isConnectedClient: false, isAgentSession: true, connectionID: null };
		expect(issueRefusal(agent, 'phone', 'read', [])?.status).toBe(403);
	});

	const app = { permission: 'delete' as const, tokenName: '', isConnectedClient: true, isAgentSession: false, connectionID: 'connection-1' };

	test('is refused to a connected app when the token would delete', () => {
		expect(issueRefusal(app, 'phone', 'delete', [])?.status).toBe(403);
		expect(issueRefusal(app, 'phone', 'write', [])).toBeNull();
	});

	test('is refused to an app whose permission nobody chose, since nothing would end the token with the app', () => {
		expect(issueRefusal({ ...app, permission: 'read', connectionID: null }, 'phone', 'read', [])?.status).toBe(403);
	});
});

describe('a name another token holds', () => {
	const reader = { permission: 'read' as const, tokenName: 'laptop', isConnectedClient: true, isAgentSession: false, connectionID: null };
	const held = [{ name: 'server', permission: 'delete' as const }, { name: 'phone', permission: 'read' as const }];

	test('is neither replaced nor revoked by a token that may do less', () => {
		expect(issueRefusal(reader, 'server', 'read', held)?.status).toBe(403);
		expect(revocationRefusal(reader, 'server', held)?.status).toBe(403);
	});

	test('is replaced and revoked by a token that may do as much', () => {
		expect(issueRefusal(reader, 'phone', 'read', held)).toBeNull();
		expect(revocationRefusal(reader, 'phone', held)).toBeNull();
	});
});

describe('revoking a token', () => {
	const caller = { permission: 'write' as const, tokenName: 'laptop' };

	test('names the token, and never the one making the call', () => {
		expect(revocationRefusal(caller, '', [])?.status).toBe(400);
		expect(revocationRefusal(caller, 'laptop', [])?.status).toBe(409);
		expect(revocationRefusal(caller, 'phone', [])).toBeNull();
	});
});
