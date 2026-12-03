import {
	SignJWT,
	createLocalJWKSet,
	decodeProtectedHeader,
	errors,
	importJWK,
	jwtVerify,
	type JSONWebKeySet,
	type JWTPayload,
	type JWTVerifyOptions,
} from 'jose';

export type RecordIdentity = {
	userID: string;
	email: string | null;
	appMetadata?: Record<string, string>;
};

export type RecordToken = { accessToken: string; expiresAt: number };

export const recordTokenLifetimeSeconds = 60 * 60;

type SigningKey = { kty: string; kid?: string; [member: string]: unknown };

const algorithmByKeyType: Record<string, string> = {
	EC: 'ES256',
	RSA: 'RS256',
	OKP: 'EdDSA',
	oct: 'HS256',
};

const remoteJWKSAlgorithms = ['ES256', 'ES384', 'ES512', 'RS256', 'RS384', 'RS512', 'PS256', 'PS384', 'PS512', 'EdDSA'];

function normalizedProjectURL(projectURL: string): string {
	return projectURL.replace(/\/+$/, '');
}

function issuerOf(projectURL: string): string {
	return `${normalizedProjectURL(projectURL)}/auth/v1`;
}

function jwksURLOf(projectURL: string): string {
	return `${normalizedProjectURL(projectURL)}/auth/v1/.well-known/jwks.json`;
}

function signingKeyOf(written: string): SigningKey {
	const parsed: unknown = JSON.parse(written);
	if (!parsed || typeof parsed !== 'object' || !('kty' in parsed) || typeof parsed.kty !== 'string') {
		throw new Error('the record signing key is not a JWK');
	}
	const kid = 'kid' in parsed && typeof parsed.kid === 'string' ? parsed.kid : undefined;
	return { ...parsed, kty: parsed.kty, kid };
}

function algorithmOf(key: SigningKey): string {
	const algorithm = algorithmByKeyType[key.kty];
	if (!algorithm) throw new Error(`no algorithm signs with a ${key.kty} key`);
	return algorithm;
}

export async function recordTokenFor(
	signingKey: string,
	projectURL: string,
	identity: RecordIdentity,
	now: Date = new Date(),
): Promise<RecordToken> {
	const key = signingKeyOf(signingKey);
	const algorithm = algorithmOf(key);
	const issuedAt = Math.floor(now.getTime() / 1000);
	const expiresAt = issuedAt + recordTokenLifetimeSeconds;
	const accessToken = await new SignJWT({
		role: 'authenticated',
		email: identity.email ?? undefined,
		app_metadata: identity.appMetadata ?? {},
		is_anonymous: false,
	})
		.setProtectedHeader({ alg: algorithm, typ: 'JWT', kid: key.kid })
		.setIssuer(issuerOf(projectURL))
		.setSubject(identity.userID)
		.setAudience('authenticated')
		.setIssuedAt(issuedAt)
		.setExpirationTime(expiresAt)
		.sign(await importJWK(keyMaterialOf(key), algorithm));
	return { accessToken, expiresAt };
}

const keyMaterialMembers = new Set(['kid', 'crv', 'x', 'y', 'd', 'k', 'n', 'e', 'p', 'q', 'dp', 'dq', 'qi']);

function keyMaterialOf(key: SigningKey): SigningKey {
	const material = Object.entries(key).filter(([member]) => keyMaterialMembers.has(member));
	return { kty: key.kty, ...Object.fromEntries(material) };
}

const privateKeyMembers = new Set(['d', 'p', 'q', 'dp', 'dq', 'qi']);

function verifyingKeyOf(key: SigningKey): SigningKey {
	if (key.kty === 'oct') return keyMaterialOf(key);
	const material = Object.entries(keyMaterialOf(key)).filter(([member]) => !privateKeyMembers.has(member));
	return { ...Object.fromEntries(material), kty: key.kty };
}

type LocalVerifier = {
	kid: string | undefined;
	algorithm: string;
	verifyingKey: Awaited<ReturnType<typeof importJWK>>;
};

const localVerifierCache = new Map<string, Promise<LocalVerifier>>();

function localVerifierOf(signingKey: string): Promise<LocalVerifier> {
	const cached = localVerifierCache.get(signingKey);
	if (cached) return cached;
	const loading = (async () => {
		const key = signingKeyOf(signingKey);
		const algorithm = algorithmOf(key);
		const verifyingKey = await importJWK(verifyingKeyOf(key), algorithm);
		return { kid: key.kid, algorithm, verifyingKey };
	})();
	localVerifierCache.set(signingKey, loading);
	loading.catch(() => localVerifierCache.delete(signingKey));
	return loading;
}

export async function verifiedRecordToken(
	signingKey: string,
	projectURL: string,
	accessToken: string,
): Promise<JWTPayload | null> {
	const { algorithm, verifyingKey } = await localVerifierOf(signingKey);
	try {
		const { payload } = await jwtVerify(accessToken, verifyingKey, {
			issuer: issuerOf(projectURL),
			audience: 'authenticated',
			algorithms: [algorithm],
			requiredClaims: ['exp'],
		});
		return payload;
	} catch (failure) {
		if (failure instanceof errors.JOSEError) return null;
		throw failure;
	}
}

type CachedJWKS = {
	keySet: ReturnType<typeof createLocalJWKSet>;
	fetchedAt: number;
	lastMissRefreshAt: number;
};

const jwksCacheTTLMs = 10 * 60 * 1000;
const jwksMissRefreshCooldownMs = 30 * 1000;
const jwksCache = new Map<string, CachedJWKS>();
const inFlightJWKS = new Map<string, Promise<CachedJWKS>>();

export function resetJWKSCacheForTests(): void {
	jwksCache.clear();
	inFlightJWKS.clear();
}

function fetchJWKS(jwksURL: string, lastMissRefreshAt: number): Promise<CachedJWKS> {
	const running = inFlightJWKS.get(jwksURL);
	if (running) return running;
	const loading = (async () => {
		const response = await fetch(jwksURL);
		if (!response.ok) {
			throw new Error(`failed to fetch JWKS (${response.status})`);
		}
		const body: unknown = await response.json();
		if (!body || typeof body !== 'object' || !Array.isArray((body as { keys?: unknown }).keys)) {
			throw new Error('JWKS response did not carry a keys array');
		}
		const entry: CachedJWKS = {
			keySet: createLocalJWKSet(body as JSONWebKeySet),
			fetchedAt: Date.now(),
			lastMissRefreshAt,
		};
		jwksCache.set(jwksURL, entry);
		return entry;
	})();
	inFlightJWKS.set(jwksURL, loading);
	loading.finally(() => inFlightJWKS.delete(jwksURL));
	return loading;
}

async function verifyWithRemoteJWKS(
	projectURL: string,
	accessToken: string,
	options: JWTVerifyOptions,
): Promise<JWTPayload | null> {
	const jwksURL = jwksURLOf(projectURL);
	const now = Date.now();
	const cached = jwksCache.get(jwksURL);
	const usedCache = cached !== undefined && now - cached.fetchedAt < jwksCacheTTLMs;
	const current = usedCache ? cached : await fetchJWKS(jwksURL, cached?.lastMissRefreshAt ?? 0);

	try {
		const { payload } = await jwtVerify(accessToken, current.keySet, options);
		return payload;
	} catch (failure) {
		if (
			failure instanceof errors.JWKSNoMatchingKey &&
			usedCache &&
			now - current.lastMissRefreshAt >= jwksMissRefreshCooldownMs
		) {
			const refreshed = await fetchJWKS(jwksURL, now);
			try {
				const { payload } = await jwtVerify(accessToken, refreshed.keySet, options);
				return payload;
			} catch (retryFailure) {
				if (retryFailure instanceof errors.JOSEError) return null;
				throw retryFailure;
			}
		}
		if (failure instanceof errors.JOSEError) return null;
		throw failure;
	}
}

export async function verifiedAccountToken(
	signingKey: string,
	projectURL: string,
	accessToken: string,
): Promise<JWTPayload | null> {
	let kid: string | undefined;
	try {
		const header = decodeProtectedHeader(accessToken);
		kid = typeof header.kid === 'string' && header.kid.length > 0 ? header.kid : undefined;
	} catch (failure) {
		if (failure instanceof errors.JOSEError || failure instanceof TypeError) return null;
		throw failure;
	}

	const local = await localVerifierOf(signingKey);
	if (kid === undefined || kid === local.kid) {
		return verifiedRecordToken(signingKey, projectURL, accessToken);
	}

	return verifyWithRemoteJWKS(projectURL, accessToken, {
		issuer: issuerOf(projectURL),
		audience: 'authenticated',
		algorithms: remoteJWKSAlgorithms,
		requiredClaims: ['exp'],
	});
}
