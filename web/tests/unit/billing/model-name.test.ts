import { describe, expect, test } from 'bun:test';
import { openRouterModelOf } from '../../../src/lib/server/model-gateway/model-name';

describe('the OpenRouter model a call names', () => {
	test('is the Anthropic model Claude Code names, in the dotted version OpenRouter lists it by', () => {
		expect(openRouterModelOf('claude-opus-5-5')).toBe('anthropic/claude-opus-5.5');
		expect(openRouterModelOf('claude-haiku-4-5')).toBe('anthropic/claude-haiku-4.5');
		expect(openRouterModelOf('claude-sonnet-5')).toBe('anthropic/claude-sonnet-5');
	});

	test('is the name as sent when no exact OpenRouter name follows from it', () => {
		expect(openRouterModelOf('claude-sonnet-4-20250514')).toBe('claude-sonnet-4-20250514');
		expect(openRouterModelOf('claude-3-5-sonnet-latest')).toBe('claude-3-5-sonnet-latest');
		expect(openRouterModelOf('anthropic/claude-opus-5.5')).toBe('anthropic/claude-opus-5.5');
		expect(openRouterModelOf('openai/gpt-5')).toBe('openai/gpt-5');
	});
});
