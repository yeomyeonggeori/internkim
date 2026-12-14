import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { importPKCS8, SignJWT } from 'jose';
import { z } from 'zod';
import { appStoreBundleID } from '../src/lib/company/app-store-products';

const connectAPI = 'https://api.appstoreconnect.apple.com';

export const resource = z.object({ id: z.string(), attributes: z.record(z.string(), z.unknown()).optional() });
export type Resource = z.infer<typeof resource>;
const page = z.object({ data: z.array(resource), links: z.object({ next: z.string().optional() }).optional() });
const single = z.object({ data: resource });

export type AppStoreConnect = {
	isDryRun: boolean;
	ask: (method: 'GET' | 'POST', path: string, body?: unknown) => Promise<unknown>;
	every: (path: string) => Promise<Resource[]>;
	create: (type: string, attributes: Record<string, unknown>, relationships: Record<string, unknown>, path?: string) => Promise<string>;
	appID: () => Promise<string>;
};

export async function appStoreConnectFromArguments(usage: string): Promise<AppStoreConnect> {
	const { values } = parseArgs({
		options: {
			'issuer-id': { type: 'string' },
			'key-id': { type: 'string' },
			'key-path': { type: 'string' },
			'dry-run': { type: 'boolean', default: false }
		}
	});
	const issuerID = values['issuer-id'];
	const keyID = values['key-id'];
	const keyPath = values['key-path'];
	if (!issuerID || !keyID || !keyPath) {
		console.error(usage);
		process.exit(2);
	}
	const isDryRun = values['dry-run'] ?? false;
	const signingKey = await importPKCS8(await readFile(keyPath, 'utf8'), 'ES256');

	async function bearerToken(): Promise<string> {
		return new SignJWT({})
			.setProtectedHeader({ alg: 'ES256', kid: keyID, typ: 'JWT' })
			.setIssuer(issuerID ?? '')
			.setIssuedAt()
			.setExpirationTime('15m')
			.setAudience('appstoreconnect-v1')
			.sign(signingKey);
	}

	async function ask(method: 'GET' | 'POST', path: string, body?: unknown): Promise<unknown> {
		const url = path.startsWith('http') ? path : `${connectAPI}${path}`;
		for (let attempt = 1; ; attempt += 1) {
			let response: Response;
			try {
				response = await fetch(url, {
					method,
					headers: { authorization: `Bearer ${await bearerToken()}`, 'content-type': 'application/json' },
					body: body === undefined ? undefined : JSON.stringify(body)
				});
			} catch (failure) {
				if (method !== 'GET' || attempt >= 3) throw failure;
				await new Promise((resolve) => setTimeout(resolve, 2 ** attempt * 1000));
				continue;
			}
			if (response.status === 429 && method === 'GET' && attempt < 3) {
				await new Promise((resolve) => setTimeout(resolve, 2 ** attempt * 1000));
				continue;
			}
			const answer: unknown = await response.json().catch(() => null);
			if (!response.ok) throw new Error(`${method} ${path} answered ${response.status}: ${JSON.stringify(answer)}`);
			return answer;
		}
	}

	async function every(path: string): Promise<Resource[]> {
		const found: Resource[] = [];
		let next: string | undefined = path;
		while (next) {
			const answer = page.parse(await ask('GET', next));
			found.push(...answer.data);
			next = answer.links?.next;
		}
		return found;
	}

	async function create(type: string, attributes: Record<string, unknown>, relationships: Record<string, unknown>, path = `/v1/${type}`): Promise<string> {
		if (isDryRun) {
			console.log(`would create ${type} ${JSON.stringify(attributes)}`);
			return `dry-run-${type}`;
		}
		const answer = single.parse(await ask('POST', path, { data: { type, attributes, relationships } }));
		return answer.data.id;
	}

	async function appID(): Promise<string> {
		const apps = await every(`/v1/apps?filter[bundleId]=${appStoreBundleID}`);
		const app = apps.find((candidate) => candidate.attributes?.bundleId === appStoreBundleID);
		if (!app) throw new Error(`App Store Connect holds no app with bundle ID ${appStoreBundleID}`);
		return app.id;
	}

	return { isDryRun, ask, every, create, appID };
}

export function related(type: string, id: string): { data: { type: string; id: string } } {
	return { data: { type, id } };
}

export function stepAtMost(points: Map<number, string>, price: number): [number, string] {
	const below = [...points].filter(([step]) => step <= price).sort(([left], [right]) => right - left);
	const chosen = below[0];
	if (!chosen) throw new Error(`no App Store price step at or below ${price}`);
	return chosen;
}
