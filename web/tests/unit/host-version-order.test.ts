import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { isOlderRelease } from '../../src/lib/host/host-version-order';

const versions = JSON.parse(
	readFileSync(new URL('../../../internal/hostversion/testdata/versions.json', import.meta.url), 'utf8')
) as { ascending: string[]; invalid: string[] };

describe('isOlderRelease', () => {
	test('every version sorts above the ones before it in the list, as the Go order does', () => {
		versions.ascending.forEach((earlier, earlierIndex) => {
			versions.ascending.slice(earlierIndex + 1).forEach((later) => {
				expect([earlier, later, isOlderRelease(earlier, later)]).toEqual([earlier, later, true]);
				expect([later, earlier, isOlderRelease(later, earlier)]).toEqual([later, earlier, false]);
			});
			expect([earlier, isOlderRelease(earlier, earlier)]).toEqual([earlier, false]);
		});
	});

	test('any date version is older than any semantic package', () => {
		expect(isOlderRelease('v2099.12.31.235959', '1:0.0.1')).toBe(true);
		expect(isOlderRelease('2099.12.31.235959', 'v0.0.1')).toBe(true);
	});

	test('an unreadable version is older than every readable one', () => {
		expect(isOlderRelease('', 'v0.0.1')).toBe(true);
		expect(isOlderRelease('dev', 'v2026.10.07.120000')).toBe(true);
		expect(isOlderRelease('v0.0.1', '')).toBe(false);
	});

	test.each(versions.invalid)('treats %p as unreadable, as the Go grammar does', (version) => {
		expect(isOlderRelease(version, '0.0.1')).toBe(true);
		expect(isOlderRelease('0.0.1', version)).toBe(false);
	});
});
