import { describe, expect, test } from "bun:test";
import { enrollBuzzIdentity, hasEnrolledBuzzIdentity, type BuzzIdentityTransport, type BuzzUnlockFactor, type BuzzVaultDocument } from "../../src/lib/buzz-identity-session";

const SECRET_KEY_HEX = "1178851e7a60684098157ea8fd4ef624c4fd094b41e274194843de1cd39c5aa8";

function fakeTransport(): BuzzIdentityTransport & { stored: BuzzVaultDocument | null; claimCount: number } {
	const state = { stored: null as BuzzVaultDocument | null, claimCount: 0 };
	return {
		stored: null,
		claimCount: 0,
		async claim() {
			state.claimCount += 1;
			this.claimCount = state.claimCount;
			return { secretHex: SECRET_KEY_HEX, publicHex: "pub" };
		},
		async fetchVault() {
			return state.stored ? { found: true, document: state.stored } : { found: false };
		},
		async storeVault(document) {
			state.stored = document;
			this.stored = document;
		},
	};
}

const passwordFactor: BuzzUnlockFactor = { kind: "password", password: "correct horse" };

describe("buzz identity session", () => {

	test("stores only opaque sealed copies, never the plaintext secret", async () => {
		const transport = fakeTransport();
		await enrollBuzzIdentity(transport, passwordFactor, "AAAA-BBBB-CCCC-DDDD-EEEE-FFFF");
		expect(JSON.stringify(transport.stored)).not.toContain(SECRET_KEY_HEX);
	});

	test("hasEnrolled reflects whether a vault exists", async () => {
		const transport = fakeTransport();
		expect(await hasEnrolledBuzzIdentity(transport)).toBe(false);
		await enrollBuzzIdentity(transport, passwordFactor);
		expect(await hasEnrolledBuzzIdentity(transport)).toBe(true);
	});
});
