import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { modelRulePatternFault } from '../../../src/lib/model-rules/model-rule-pattern';

const fixturePath = fileURLToPath(
	new URL('../../../../internal/personaldata/testdata/company-rule-patterns.json', import.meta.url)
);
const fixture = z
	.strictObject({ accepted: z.array(z.string()), refused: z.array(z.string()) })
	.parse(JSON.parse(readFileSync(fixturePath, 'utf8')));

describe('a model rule pattern', () => {
	test.each(fixture.accepted)('the host can match %p', (pattern) => {
		expect(modelRulePatternFault(pattern)).toBeUndefined();
	});

	test.each(fixture.refused)('the host cannot match %p', (pattern) => {
		expect(modelRulePatternFault(pattern)).toBeDefined();
	});

	test('a parenthesis or backslash inside a character class is only a character', () => {
		expect(modelRulePatternFault('[(?=]x')).toBeUndefined();
		expect(modelRulePatternFault('[\\](?!]+')).toBeUndefined();
	});

	test('an escaped parenthesis opens no group', () => {
		expect(modelRulePatternFault('\\(?=x')).toBeUndefined();
		expect(modelRulePatternFault('\\\\1')).toBeUndefined();
	});
});
