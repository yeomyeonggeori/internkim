import { afterEach, describe, expect, test } from 'bun:test';
import { SignJWT, decodeJwt, exportJWK, generateKeyPair } from 'jose';
import { callingMember } from '../../../src/lib/server/member-request';
import { toolCalledByMember } from '../../../src/lib/server/public-api/tool-call';
import { recordTokenFor, resetJWKSCacheForTests } from '../../../src/lib/server/record-token';

const projectURL = 'https://example.supabase.co';
const secret = new TextEncoder().encode('a-local-secret-of-at-least-thirty-two-characters');
const signingKey = JSON.stringify({ kty: 'oct', k: Buffer.from(secret).toString('base64url') });
const environment = {
	SUPABASE_URL: projectURL,
	SUPABASE_PUBLISHABLE_KEY: 'publishable-key',
	SUPABASE_SECRET_KEY: 'secret-key',
	SUPABASE_JWT_SIGNING_KEY: signingKey
};

const companyRow = {
	id: '33333333-3333-3333-3333-333333333333',
	name: 'Example Co',
	country: 'KR',
	locale: 'ko',
	timezone: 'Asia/Seoul',
	currency_code: 'KRW',
	work_locations: [],
	rules: {},
	profile: {},
	profile_image: null,
	task_vocabulary: {},
	crm_vocabulary: { organization_types: [], pipelines: [] }
};

const originalFetch = globalThis.fetch;

afterEach(() => {
	globalThis.fetch = originalFetch;
	resetJWKSCacheForTests();
});

function withMockFetch(handler: (url: URL, init?: RequestInit) => Response | Promise<Response>) {
	const requests: { method: string; path: string; search: string }[] = [];
	globalThis.fetch = Object.assign(
		async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
			const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
			requests.push({ method: init?.method ?? 'GET', path: url.pathname, search: url.search });
			return handler(url, init);
		},
		{ preconnect() {} }
	);
	return requests;
}

async function refusalOf(call: Promise<unknown>): Promise<{ status: number; message: string }> {
	try {
		await call;
	} catch (thrown) {
		const refusal = thrown as { status?: number; body?: { message?: string } };
		return { status: refusal.status ?? 0, message: refusal.body?.message ?? '' };
	}
	throw new Error('expected a refusal');
}

async function makeAsymmetricKey(kid: string) {
	const { privateKey, publicKey } = await generateKeyPair('ES256', { extractable: true });
	const privateJWK = { ...(await exportJWK(privateKey)), kid, alg: 'ES256', use: 'sig' };
	const publicJWK = { ...(await exportJWK(publicKey)), kid, alg: 'ES256', use: 'sig' };
	return { privateKey, privateJWK, publicJWK };
}

describe('callingMember avoids redundant network roundtrips', () => {
	test('verifies a local standby-key JWT without JWKS or /auth/v1/user calls and joins company in 1 query', async () => {
		const standby = await makeAsymmetricKey('standby-key');
		const standbyEnv = {
			...environment,
			SUPABASE_URL: `${projectURL}/`,
			SUPABASE_JWT_SIGNING_KEY: JSON.stringify(standby.privateJWK)
		};
		const token = await recordTokenFor(standbyEnv.SUPABASE_JWT_SIGNING_KEY, standbyEnv.SUPABASE_URL, {
			userID: '11111111-1111-1111-1111-111111111111',
			email: 'sample@example.com'
		});
		const requests = withMockFetch((url) => {
			if (url.pathname === '/rest/v1/member') {
				return Response.json({
					id: '22222222-2222-2222-2222-222222222222',
					company_id: companyRow.id,
					email: null,
					company: companyRow
				});
			}
			throw new Error(`unexpected request ${url.pathname}`);
		});

		const member = await callingMember(
			new Request('https://space.example.test/api/v1/tools', {
				headers: { Authorization: `Bearer ${token.accessToken}` }
			}),
			standbyEnv
		);

		expect(member.memberID).toBe('22222222-2222-2222-2222-222222222222');
		expect(member.companyID).toBe(companyRow.id);
		expect(member.email).toBe('sample@example.com');
		expect(member.company).toEqual(companyRow);
		expect(requests).toHaveLength(1);
		expect(requests[0].path).toBe('/rest/v1/member');

		const answer = await toolCalledByMember(
			{ environment: standbyEnv, appAddress: 'https://space.example.test' },
			member,
			'company_settings_get',
			{ input: { includeProfileImage: false } }
		);
		expect(answer.status).toBe(200);
		expect(answer.body).toMatchObject({ result: { name: 'Example Co', timeZone: 'Asia/Seoul', currencyCode: 'KRW' } });
		expect(requests).toHaveLength(1);
	});

	test('verifies a GoTrue active-key JWT via cached JWKS without calling /auth/v1/user', async () => {
		const standby = await makeAsymmetricKey('standby-key');
		const gotrueActive = await makeAsymmetricKey('gotrue-active-1');
		const prodEnv = {
			...environment,
			SUPABASE_URL: `${projectURL}/`,
			SUPABASE_JWT_SIGNING_KEY: JSON.stringify(standby.privateJWK)
		};
		const nowSeconds = Math.floor(Date.now() / 1000);
		const browserToken = await new SignJWT({
			role: 'authenticated',
			email: 'human@example.com'
		})
			.setProtectedHeader({ alg: 'ES256', typ: 'JWT', kid: 'gotrue-active-1' })
			.setIssuer(`${projectURL}/auth/v1`)
			.setSubject('11111111-1111-1111-1111-111111111111')
			.setAudience('authenticated')
			.setIssuedAt(nowSeconds)
			.setExpirationTime(nowSeconds + 3600)
			.sign(gotrueActive.privateKey);

		const requests = withMockFetch((url) => {
			if (url.pathname === '/auth/v1/.well-known/jwks.json') {
				return Response.json({ keys: [gotrueActive.publicJWK] });
			}
			if (url.pathname === '/rest/v1/member') {
				return Response.json({
					id: '22222222-2222-2222-2222-222222222222',
					company_id: companyRow.id,
					email: 'human@example.com',
					company: companyRow
				});
			}
			throw new Error(`unexpected request ${url.pathname}`);
		});

		const first = await callingMember(
			new Request('https://space.example.test/api/v1/tools', {
				headers: { Authorization: `Bearer ${browserToken}` }
			}),
			prodEnv
		);
		expect(first.memberID).toBe('22222222-2222-2222-2222-222222222222');
		expect(requests.map((r) => r.path)).toEqual(['/auth/v1/.well-known/jwks.json', '/rest/v1/member']);

		const second = await callingMember(
			new Request('https://space.example.test/api/v1/tools', {
				headers: { Authorization: `Bearer ${browserToken}` }
			}),
			prodEnv
		);
		expect(second.memberID).toBe('22222222-2222-2222-2222-222222222222');
		expect(requests.map((r) => r.path)).toEqual([
			'/auth/v1/.well-known/jwks.json',
			'/rest/v1/member',
			'/rest/v1/member'
		]);
		expect(requests.some((r) => r.path === '/auth/v1/user')).toBe(false);
	});

	test('rotates keys cleanly by refreshing JWKS once on an unknown kid', async () => {
		const standby = await makeAsymmetricKey('standby-key');
		const keyV1 = await makeAsymmetricKey('gotrue-v1');
		const keyV2 = await makeAsymmetricKey('gotrue-v2');
		const prodEnv = {
			...environment,
			SUPABASE_JWT_SIGNING_KEY: JSON.stringify(standby.privateJWK)
		};
		const nowSeconds = Math.floor(Date.now() / 1000);
		const makeToken = (kid: string, key: CryptoKey) =>
			new SignJWT({ role: 'authenticated', email: 'human@example.com' })
				.setProtectedHeader({ alg: 'ES256', typ: 'JWT', kid })
				.setIssuer(`${projectURL}/auth/v1`)
				.setSubject('11111111-1111-1111-1111-111111111111')
				.setAudience('authenticated')
				.setIssuedAt(nowSeconds)
				.setExpirationTime(nowSeconds + 3600)
				.sign(key);

		const tokenV1 = await makeToken('gotrue-v1', keyV1.privateKey);
		const tokenV2 = await makeToken('gotrue-v2', keyV2.privateKey);

		let rotated = false;
		const requests = withMockFetch((url) => {
			if (url.pathname === '/auth/v1/.well-known/jwks.json') {
				return Response.json({ keys: rotated ? [keyV1.publicJWK, keyV2.publicJWK] : [keyV1.publicJWK] });
			}
			if (url.pathname === '/rest/v1/member') {
				return Response.json({
					id: '22222222-2222-2222-2222-222222222222',
					company_id: companyRow.id,
					email: 'human@example.com',
					company: companyRow
				});
			}
			throw new Error(`unexpected request ${url.pathname}`);
		});

		await callingMember(
			new Request('https://space.example.test/api/v1/tools', {
				headers: { Authorization: `Bearer ${tokenV1}` }
			}),
			prodEnv
		);
		expect(requests.filter((r) => r.path === '/auth/v1/.well-known/jwks.json')).toHaveLength(1);

		rotated = true;
		const afterRotation = await callingMember(
			new Request('https://space.example.test/api/v1/tools', {
				headers: { Authorization: `Bearer ${tokenV2}` }
			}),
			prodEnv
		);
		expect(afterRotation.memberID).toBe('22222222-2222-2222-2222-222222222222');
		expect(requests.filter((r) => r.path === '/auth/v1/.well-known/jwks.json')).toHaveLength(2);

		await callingMember(
			new Request('https://space.example.test/api/v1/tools', {
				headers: { Authorization: `Bearer ${tokenV2}` }
			}),
			prodEnv
		);
		expect(requests.filter((r) => r.path === '/auth/v1/.well-known/jwks.json')).toHaveLength(2);
	});

	test('refuses invalid, expired, or exp-less JWTs locally with zero network requests', async () => {
		const requests = withMockFetch((url) => {
			throw new Error(`unexpected network request ${url.pathname}`);
		});

		const malformed = await refusalOf(
			callingMember(
				new Request('https://space.example.test/api/v1/tools', {
					headers: { Authorization: 'Bearer invalid-session' }
				}),
				environment
			)
		);
		expect(malformed).toEqual({ status: 401, message: 'sign in first' });

		const invalid = await refusalOf(
			callingMember(
				new Request('https://space.example.test/api/v1/tools', {
					headers: { Authorization: 'Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c2VyIn0.bad-sig' }
				}),
				environment
			)
		);
		expect(invalid).toEqual({ status: 401, message: 'sign in first' });

		const expired = await recordTokenFor(
			signingKey,
			projectURL,
			{ userID: '11111111-1111-1111-1111-111111111111', email: 'sample@example.com' },
			new Date('2020-01-01T00:00:00Z')
		);
		const expiredRefusal = await refusalOf(
			callingMember(
				new Request('https://space.example.test/api/v1/tools', {
					headers: { Authorization: `Bearer ${expired.accessToken}` }
				}),
				environment
			)
		);
		expect(expiredRefusal).toEqual({ status: 401, message: 'sign in first' });

		const missingExp = await new SignJWT({ role: 'authenticated', email: 'sample@example.com' })
			.setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
			.setIssuer(`${projectURL}/auth/v1`)
			.setSubject('11111111-1111-1111-1111-111111111111')
			.setAudience('authenticated')
			.sign(secret);
		const missingExpRefusal = await refusalOf(
			callingMember(
				new Request('https://space.example.test/api/v1/tools', {
					headers: { Authorization: `Bearer ${missingExp}` }
				}),
				environment
			)
		);
		expect(missingExpRefusal).toEqual({ status: 401, message: 'sign in first' });
		expect(requests).toHaveLength(0);

		const gotrueActive = await makeAsymmetricKey('gotrue-no-exp');
		const jwksRequests = withMockFetch((url) => {
			if (url.pathname === '/auth/v1/.well-known/jwks.json') {
				return Response.json({ keys: [gotrueActive.publicJWK] });
			}
			throw new Error(`unexpected request ${url.pathname}`);
		});
		const jwksMissingExp = await new SignJWT({ role: 'authenticated', email: 'human@example.com' })
			.setProtectedHeader({ alg: 'ES256', typ: 'JWT', kid: 'gotrue-no-exp' })
			.setIssuer(`${projectURL}/auth/v1`)
			.setSubject('11111111-1111-1111-1111-111111111111')
			.setAudience('authenticated')
			.sign(gotrueActive.privateKey);
		const jwksMissingExpRefusal = await refusalOf(
			callingMember(
				new Request('https://space.example.test/api/v1/tools', {
					headers: { Authorization: `Bearer ${jwksMissingExp}` }
				}),
				environment
			)
		);
		expect(jwksMissingExpRefusal).toEqual({ status: 401, message: 'sign in first' });
		expect(jwksRequests.map((r) => r.path)).toEqual(['/auth/v1/.well-known/jwks.json']);
	});

	test('resolves a personal access token in a single credential+member query without redundant member reads', async () => {
		const now = new Date();
		const requests = withMockFetch((url) => {
			if (url.pathname === '/rest/v1/credential') {
				return Response.json({
					id: '44444444-4444-4444-4444-444444444444',
					member_id: '22222222-2222-2222-2222-222222222222',
					permission: 'write',
					name: 'cli-token',
					settings: {
						expiresAt: new Date(now.getTime() + 86_400_000).toISOString(),
						lastUsedAt: now.toISOString()
					},
					member: {
						company_id: '33333333-3333-3333-3333-333333333333',
						user_id: '11111111-1111-1111-1111-111111111111',
						email: 'sample@example.com',
						can_read_the_company: true
					}
				});
			}
			throw new Error(`unexpected request ${url.pathname}`);
		});

		const member = await callingMember(
			new Request('https://space.example.test/api/v1/tools', {
				headers: { Authorization: 'Bearer ik_0123456789abcdef' }
			}),
			environment
		);

		expect(member.memberID).toBe('22222222-2222-2222-2222-222222222222');
		expect(member.companyID).toBe('33333333-3333-3333-3333-333333333333');
		expect(member.email).toBe('sample@example.com');
		expect(member.permission).toBe('write');
		expect(member.tokenName).toBe('cli-token');
		expect(requests).toHaveLength(1);
		expect(requests[0].path).toBe('/rest/v1/credential');
	});

	test('reads the record for a connected app with a session of its own, which names no app', async () => {
		const accountID = '11111111-1111-1111-1111-111111111111';
		const now = Math.floor(Date.now() / 1000);
		const connectedToken = await new SignJWT({ role: 'authenticated', email: 'sample@example.com', client_id: 'oauth-mcp-client' })
			.setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
			.setIssuer(`${projectURL}/auth/v1`)
			.setSubject(accountID)
			.setAudience('authenticated')
			.setIssuedAt(now)
			.setExpirationTime(now + 3600)
			.sign(secret);
		withMockFetch((url) => {
			if (url.pathname === '/rest/v1/credential') return Response.json({ permission: 'read' });
			if (url.pathname === '/auth/v1/user') return Response.json({ id: accountID, email: 'sample@example.com' });
			if (url.pathname === '/rest/v1/member') {
				return Response.json({ id: '22222222-2222-2222-2222-222222222222', company_id: companyRow.id, email: 'sample@example.com', company: companyRow });
			}
			throw new Error(`unexpected request ${url.pathname}`);
		});

		const member = await callingMember(
			new Request('https://space.example.test/api/v1/mcp', { headers: { Authorization: `Bearer ${connectedToken}` } }),
			environment
		);

		expect(member).toMatchObject({ permission: 'read', isConnectedClient: true, tokenName: '' });
		const claims = decodeJwt(member.accessToken);
		expect(claims.sub).toBe(accountID);
		expect(claims.client_id).toBeUndefined();
	});

	test('verifies OAuth connected-app tokens live against GoTrue so revoked grants fail closed with 401', async () => {
		const now = Math.floor(Date.now() / 1000);
		const connectedToken = await new SignJWT({
			role: 'authenticated',
			email: 'sample@example.com',
			client_id: 'oauth-mcp-client'
		})
			.setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
			.setIssuer(`${projectURL}/auth/v1`)
			.setSubject('11111111-1111-1111-1111-111111111111')
			.setAudience('authenticated')
			.setIssuedAt(now)
			.setExpirationTime(now + 3600)
			.sign(secret);

		const requests = withMockFetch((url) => {
			if (url.pathname === '/rest/v1/member') {
				return Response.json({ id: '22222222-2222-2222-2222-222222222222' });
			}
			if (url.pathname === '/rest/v1/credential') {
				return Response.json({ permission: 'write' });
			}
			if (url.pathname === '/auth/v1/user') {
				return Response.json({ error: 'oauth grant revoked' }, { status: 403 });
			}
			throw new Error(`unexpected request ${url.pathname}`);
		});

		const refusal = await refusalOf(
			callingMember(
				new Request('https://space.example.test/api/v1/mcp', {
					headers: { Authorization: `Bearer ${connectedToken}` }
				}),
				environment
			)
		);
		expect(refusal).toEqual({ status: 401, message: 'sign in first' });
		expect(requests.map((r) => r.path)).toContain('/auth/v1/user');
	});
});
