import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { reservedFirstSegments } from '../../../src/lib/company-path';

const repositoryRoot = new URL('../../../../', import.meta.url);
const startupUrlPath = new URL('.dependency/internkim-app/src-tauri/src/startup_url.rs', repositoryRoot);

function parseRustReservedFirstSegments(source: string): string[] {
	const match = source.match(/const\s+RESERVED_FIRST_SEGMENTS\s*:\s*&\[&str\]\s*=\s*&\[([\s\S]*?)\];/);
	if (!match) {
		throw new Error('RESERVED_FIRST_SEGMENTS constant not found in startup_url.rs');
	}
	return [...match[1].matchAll(/"([^"]+)"/g)].map((entry) => entry[1]);
}

describe('startup_url RESERVED_FIRST_SEGMENTS stays in step with company-path reservedFirstSegments', () => {
	test('the Rust startup URL classifier and web company-path declare the exact same reserved segments', () => {
		const rustSegments = parseRustReservedFirstSegments(readFileSync(startupUrlPath, 'utf8'));
		expect(rustSegments.length).toBeGreaterThan(0);
		expect(new Set(rustSegments)).toEqual(new Set(reservedFirstSegments));
		expect(rustSegments.length).toBe(new Set(rustSegments).size);
	});
});
