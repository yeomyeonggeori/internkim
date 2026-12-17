import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { installedServersHeldMilliseconds, recordCatalogName, RecordCatalogs, ticketOf, type MemberSession } from './record-catalog';

type PluginServerDeclaration = { mcpServers: Record<string, { type: string; url: string } | undefined> };

const anHourFromNow = () => Math.floor(Date.now() / 1000) + 3600;

function aCatalogWith(
	mintFor: (requesterEmail: string) => Promise<MemberSession>,
	appURL = 'http://app.test'
) {
	return new RecordCatalogs({ appURL, loopbackURL: 'http://127.0.0.1:18091', mintFor });
}

function aCall(url: string) {
	return new Request(url, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} })
	});
}

describe('the address a session is given', () => {
	test('names this relay, not the company app', async () => {
		const catalogs = aCatalogWith(async () => ({ accessToken: 'a', expiresAt: anHourFromNow() }));

		const [server] = await catalogs.serversFor('sample@example.test', 'ticket-1');

		expect(server.type).toBe('http');
		expect(server.url.startsWith('http://127.0.0.1:18091/mcp/')).toBe(true);
		expect(server.headers).toEqual([]);
	});

	test('is the ticket the session holds, so it outlives this relay', async () => {
		const catalogs = aCatalogWith(async () => ({ accessToken: 'a', expiresAt: anHourFromNow() }));

		const [server] = await catalogs.serversFor('sample@example.test', 'ticket-1');

		expect(server.url).toBe('http://127.0.0.1:18091/mcp/ticket-1');
	});

	test('is nothing at all for a requester with no address', async () => {
		const catalogs = aCatalogWith(async () => ({ accessToken: 'a', expiresAt: anHourFromNow() }));

		expect(await catalogs.serversFor('  ', 'ticket-1')).toEqual([]);
	});
});

describe('the servers of installed plugins', () => {
	const externalServersURL = 'http://127.0.0.1:18094/external/';

	function aCatalogNamingPlugins(report: (line: string) => void = () => {}) {
		return new RecordCatalogs({
			appURL: 'http://app.test',
			loopbackURL: 'http://127.0.0.1:18091',
			mintFor: async () => ({ accessToken: 'a-member-token', expiresAt: anHourFromNow() }),
			externalServersURL,
			hostServiceToken: async () => 'token-of-the-host-services',
			report
		});
	}

	function pluginsInstalled(servers: string[][]) {
		return Response.json({
			tool: 'plugin_list',
			result: { count: servers.length, plugins: servers.map((names) => ({ servers: names.map((name) => ({ name })) })) }
		});
	}

	async function withFetch<T>(answer: (url: string, init?: RequestInit) => Response, run: () => Promise<T>): Promise<T> {
		const originalFetch = globalThis.fetch;
		globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => answer(String(input), init)) as typeof fetch;
		try {
			return await run();
		} finally {
			globalThis.fetch = originalFetch;
		}
	}

	test('follow the record, each at the loopback proxy, carrying the host service token and the requester', async () => {
		const asked: { url: string; authorization: string }[] = [];
		const servers = await withFetch(
			(url, init) => {
				asked.push({ url, authorization: new Headers(init?.headers).get('Authorization') ?? '' });
				return pluginsInstalled([['googlecalendar']]);
			},
			() => aCatalogNamingPlugins().serversFor('Sample@example.test', 'ticket-1')
		);

		expect(servers.map((server) => server.name)).toEqual([recordCatalogName, 'googlecalendar']);
		expect(servers[1]).toEqual({
			type: 'http',
			name: 'googlecalendar',
			url: `${externalServersURL}googlecalendar`,
			headers: [
				{ name: 'Authorization', value: 'Bearer token-of-the-host-services' },
				{ name: 'X-INTERNKIM-REQUESTER-EMAIL', value: 'sample@example.test' }
			]
		});
		expect(asked).toEqual([{ url: 'http://app.test/api/v1/tools/plugin_list/invoke', authorization: 'Bearer a-member-token' }]);
	});

	test('are read once while fresh, and again once they are held longer than that', async () => {
		let reads = 0;
		const catalogs = aCatalogNamingPlugins();
		const realNow = Date.now;
		await withFetch(
			() => {
				reads += 1;
				return pluginsInstalled([['googlecalendar'], ['googlecalendar', 'googledrive']]);
			},
			async () => {
				expect((await catalogs.serversFor('sample@example.test', 'ticket-1')).map((server) => server.name)).toEqual([
					recordCatalogName,
					'googlecalendar',
					'googledrive'
				]);
				await catalogs.serversFor('sample@example.test', 'ticket-2');
				const later = realNow() + installedServersHeldMilliseconds + 1;
				Date.now = () => later;
				try {
					await catalogs.serversFor('sample@example.test', 'ticket-3');
				} finally {
					Date.now = realNow;
				}
			}
		);

		expect(reads).toBe(2);
	});

	test('leave the record named, and say why, when the installed plugins cannot be read', async () => {
		const reported: string[] = [];
		const servers = await withFetch(
			() => Response.json({ message: 'the control plane is not configured' }, { status: 500 }),
			() => aCatalogNamingPlugins((line) => reported.push(line)).serversFor('sample@example.test', 'ticket-1')
		);

		expect(servers.map((server) => server.name)).toEqual([recordCatalogName]);
		expect(reported).toEqual([
			'no external servers named for sample@example.test: Error: plugin_list answered 500: {"message":"the control plane is not configured"}'
		]);
	});
});

describe('a call against that address', () => {
	test('is forwarded to the company catalog as the person the ticket names', async () => {
		let sentTo = '';
		let sentAuthorization = '';
		const originalFetch = globalThis.fetch;
		globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
			sentTo = String(input);
			sentAuthorization = String((init?.headers as Record<string, string>).Authorization);
			return new Response('{"result":{}}', {
				status: 200,
				headers: { 'Content-Type': 'application/json' }
			});
		}) as typeof fetch;
		try {
			const catalogs = aCatalogWith(async () => ({
				accessToken: 'a-member-token',
				expiresAt: anHourFromNow()
			}));
			const url = (await catalogs.serversFor('sample@example.test', 'ticket-1'))[0].url;

			const answered = await catalogs.serve(aCall(url), ticketOf(new URL(url).pathname));

			expect(answered.status).toBe(200);
			expect(sentTo).toBe('http://app.test/api/v1/mcp');
			expect(sentAuthorization).toBe('Bearer a-member-token');
		} finally {
			globalThis.fetch = originalFetch;
		}
	});

	test('mints once while the session is fresh and again once it is nearly spent', async () => {
		let mintCount = 0;
		const originalFetch = globalThis.fetch;
		globalThis.fetch = (async () =>
			new Response('{}', {
				status: 200,
				headers: { 'Content-Type': 'application/json' }
			})) as unknown as typeof fetch;
		try {
			const catalogs = aCatalogWith(async () => {
				mintCount += 1;
				return { accessToken: `token-${mintCount}`, expiresAt: Math.floor(Date.now() / 1000) + 60 };
			});
			const url = (await catalogs.serversFor('sample@example.test', 'ticket-1'))[0].url;
			const ticket = ticketOf(new URL(url).pathname);

			await catalogs.serve(aCall(url), ticket);
			await catalogs.serve(aCall(url), ticket);

			expect(mintCount).toBe(2);
		} finally {
			globalThis.fetch = originalFetch;
		}
	});

	test('is refused, as an answer to that call, when nobody opened a catalog under that ticket', async () => {
		const catalogs = aCatalogWith(async () => ({ accessToken: 'a', expiresAt: anHourFromNow() }));

		const answered = await catalogs.serve(aCall('http://127.0.0.1:18091/mcp/nobody'), 'nobody');

		expect(await answered.json()).toEqual(aRefusalSaying('this relay opened no record catalog under that address'));
	});

	test('says why when the record refuses to sign the person in', async () => {
		const catalogs = aCatalogWith(async () => {
			throw new Error('no member here has email identity');
		});
		const url = (await catalogs.serversFor('sample@example.test', 'ticket-1'))[0].url;

		const answered = await catalogs.serve(aCall(url), ticketOf(new URL(url).pathname));

		expect(await answered.json()).toEqual(
			aRefusalSaying('the record would not open a session for sample@example.test: Error: no member here has email identity')
		);
	});

	test('says what the company app answered when it answers with no call result', async () => {
		const originalFetch = globalThis.fetch;
		globalThis.fetch = (async () =>
			Response.json({ message: 'the control plane is not configured' }, { status: 500 })) as unknown as typeof fetch;
		try {
			const catalogs = aCatalogWith(async () => ({ accessToken: 'a', expiresAt: anHourFromNow() }));
			const url = (await catalogs.serversFor('sample@example.test', 'ticket-1'))[0].url;

			const answered = await catalogs.serve(aCall(url), ticketOf(new URL(url).pathname));

			expect(await answered.json()).toEqual(
				aRefusalSaying('the company app answered 500: {"message":"the control plane is not configured"}')
			);
		} finally {
			globalThis.fetch = originalFetch;
		}
	});

	test('says the company app could not be reached when it cannot', async () => {
		const originalFetch = globalThis.fetch;
		globalThis.fetch = (async () => {
			throw new Error('Unable to connect');
		}) as unknown as typeof fetch;
		try {
			const catalogs = aCatalogWith(async () => ({ accessToken: 'a', expiresAt: anHourFromNow() }));
			const url = (await catalogs.serversFor('sample@example.test', 'ticket-1'))[0].url;

			const answered = await catalogs.serve(aCall(url), ticketOf(new URL(url).pathname));

			expect(await answered.json()).toEqual(
				aRefusalSaying('the company app at http://app.test could not be reached: Error: Unable to connect')
			);
		} finally {
			globalThis.fetch = originalFetch;
		}
	});
});

function aRefusalSaying(message: string) {
	return { jsonrpc: '2.0', id: 1, error: { code: -32603, message } };
}

describe('the tool server the plugin declares', () => {
	test('is the one this relay hands the agent, under the same name and at the same route', () => {
		const declarationPath = join(import.meta.dir, '..', '..', '.dependency', 'internkim-plugin', 'mcp.json');
		const declaration: PluginServerDeclaration = JSON.parse(readFileSync(declarationPath, 'utf8'));
		const server = declaration.mcpServers[recordCatalogName];

		expect(server?.type).toBe('streamable-http');
		expect(new URL(server?.url ?? 'https://unnamed.invalid').pathname).toBe('/v1/mcp');
	});
});
