import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, test } from 'bun:test';

const sourceRoot = join(import.meta.dir, '../../src');
const canonicalTimeModule = 'lib/time.ts';

function walk(directory: string): string[] {
	const files: string[] = [];
	for (const entry of readdirSync(directory, { withFileTypes: true })) {
		const path = join(directory, entry.name);
		if (entry.isDirectory()) {
			files.push(...walk(path));
			continue;
		}
		if (entry.name.endsWith('.ts') || entry.name.endsWith('.svelte')) {
			files.push(path);
		}
	}
	return files;
}

const forbiddenPatterns: { label: string; pattern: RegExp }[] = [
	{
		label: 'duplicate device timezone lookup (use deviceTimeZone from $lib/time)',
		pattern: /Intl\.DateTimeFormat\(\)\.resolvedOptions\(\)\.timeZone/
	},
	{
		label: 'duplicate IANA timezone validator (use isValidTimeZone from $lib/time)',
		pattern: /function\s+is(?:Valid)?TimeZone\s*\(/
	},
	{
		label: 'duplicate Intl en-CA YYYY-MM-DD formatter (use dayIn/wallDateTimeIn from $lib/time)',
		pattern: /new\s+Intl\.DateTimeFormat\(\s*['"]en-CA['"]/
	},
	{
		label: 'duplicate Intl wall-clock parts extractor (use wallDateTimeIn from $lib/time)',
		pattern: /function\s+dateParts\s*\(/
	}
];

describe('time and timezone primitives have one source of truth', () => {
	test('no module outside src/lib/time.ts re-implements timezone parsing or device-zone lookup', () => {
		const violations: string[] = [];
		for (const filePath of walk(sourceRoot)) {
			const rel = relative(sourceRoot, filePath).replaceAll('\\', '/');
			if (rel === canonicalTimeModule) continue;
			const content = readFileSync(filePath, 'utf8');
			for (const { label, pattern } of forbiddenPatterns) {
				if (pattern.test(content)) {
					violations.push(`${rel}: ${label}`);
				}
			}
		}
		expect(violations).toEqual([]);
	});
});
