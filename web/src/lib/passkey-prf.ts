const CREDENTIAL_STORAGE_KEY = "internkim.buzz.passkey.credentialId";

export const buzzIdentityPrfSalt = new TextEncoder().encode("internkim-buzz-identity-prf-v1");

// The PRF extension (WebAuthn Level 3, section 10.1.4) is not in TypeScript's lib.dom.
type PrfExtensionInput = { prf: { eval?: { first: BufferSource } } };
type PrfExtensionOutput = { prf?: { results?: { first?: ArrayBuffer } } };

export type PasskeyOutput = { output: Uint8Array; credentialID: string };

function bytesToBase64url(bytes: Uint8Array): string {
	let binary = "";
	for (const byte of bytes) binary += String.fromCharCode(byte);
	return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64urlToBytes(value: string): Uint8Array {
	const padded = value.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(value.length / 4) * 4, "=");
	const binary = atob(padded);
	const bytes = new Uint8Array(binary.length);
	for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
	return bytes;
}

export function isPasskeySupported(): boolean {
	return (
		typeof window !== "undefined" &&
		typeof window.PublicKeyCredential !== "undefined" &&
		typeof navigator !== "undefined" &&
		navigator.credentials != null
	);
}

export function registeredPasskeyCredential(): string | null {
	if (typeof window === "undefined") return null;
	return window.localStorage.getItem(CREDENTIAL_STORAGE_KEY);
}

export async function registerPasskey(email: string, displayName: string): Promise<string> {
	const challenge = crypto.getRandomValues(new Uint8Array(32));
	const credential = (await navigator.credentials.create({
		publicKey: {
			challenge,
			rp: { name: "internkim", id: window.location.hostname },
			user: { id: new TextEncoder().encode(email), name: email, displayName: displayName || email },
			pubKeyCredParams: [
				{ type: "public-key", alg: -7 },
				{ type: "public-key", alg: -257 },
			],
			authenticatorSelection: { residentKey: "required", userVerification: "preferred" },
			extensions: { prf: {} } as AuthenticationExtensionsClientInputs & PrfExtensionInput,
		},
	})) as PublicKeyCredential | null;
	if (!credential) throw new Error("passkey registration was cancelled");
	const credentialID = bytesToBase64url(new Uint8Array(credential.rawId));
	window.localStorage.setItem(CREDENTIAL_STORAGE_KEY, credentialID);
	return credentialID;
}

async function assertPasskey(salt: Uint8Array, credentialID: string | null): Promise<PublicKeyCredential> {
	const allowCredentials = credentialID
		? [{ id: base64urlToBytes(credentialID) as BufferSource, type: "public-key" as const }]
		: [];
	const assertion = (await navigator.credentials.get({
		publicKey: {
			challenge: crypto.getRandomValues(new Uint8Array(32)),
			rpId: window.location.hostname,
			allowCredentials,
			userVerification: "preferred",
			extensions: { prf: { eval: { first: salt as BufferSource } } } as AuthenticationExtensionsClientInputs & PrfExtensionInput,
		},
	})) as PublicKeyCredential | null;
	if (!assertion) throw new Error("passkey unlock was cancelled");
	return assertion;
}

function passkeyPrfOutput(assertion: PublicKeyCredential): Uint8Array {
	const results = assertion.getClientExtensionResults() as PrfExtensionOutput;
	const first = results.prf?.results?.first;
	if (!first) throw new Error("this authenticator does not support the PRF extension");
	return new Uint8Array(first);
}

export async function derivePasskeyOutput(salt: Uint8Array, credentialID = registeredPasskeyCredential()): Promise<PasskeyOutput> {
	const assertion = await assertPasskey(salt, credentialID);
	return { output: passkeyPrfOutput(assertion), credentialID: bytesToBase64url(new Uint8Array(assertion.rawId)) };
}

export async function loginWithPasskey(salt: Uint8Array): Promise<{ email: string; output: Uint8Array }> {
	const assertion = await assertPasskey(salt, registeredPasskeyCredential());
	const userHandle = (assertion.response as AuthenticatorAssertionResponse).userHandle;
	if (!userHandle) throw new Error("이 패스키에는 계정 정보가 없습니다. 이메일로 로그인하세요.");
	return { email: new TextDecoder().decode(userHandle), output: passkeyPrfOutput(assertion) };
}
