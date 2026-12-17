import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { primaryModel } from '../../src/lib/server/model-gateway/primary-model';

const ladderSource = readFileSync(new URL('../../../internal/modelladder/model_ladder.go', import.meta.url), 'utf8');

describe('the default model is one name', () => {
	test('the web app translates with the model the agent runs on', () => {
		expect(primaryModel).toBe(ladderSource.match(/\bPrimaryModel\s*=\s*"([^"]+)"/)?.[1] ?? '');
	});
});
