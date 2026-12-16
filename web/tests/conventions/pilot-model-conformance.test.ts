import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

function quotedAfter(relativePath: string, pattern: RegExp): string | undefined {
	const source = readFileSync(new URL(relativePath, import.meta.url), 'utf8');
	return pattern.exec(source)?.[1];
}

describe('the pilot model', () => {
	test('is the model the agent runs on, which internal/modelladder names', () => {
		const primaryModel = quotedAfter('../../../internal/modelladder/model_ladder.go', /PrimaryModel\s*=\s*"([^"]+)"/);
		const pilotModel = quotedAfter('../pilot/run-pilot.ts', /const model = '([^']+)'/);

		expect(primaryModel).toBeDefined();
		expect(pilotModel).toBe(primaryModel);
	});
});
