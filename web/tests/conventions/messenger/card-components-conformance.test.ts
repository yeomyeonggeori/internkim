import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { CARD_COMPONENT_NAMES } from '../../../src/lib/components/channel/a2ui-card';

const compilerSource = readFileSync(new URL('../../../../.dependency/blueclaw/chatd/src/card.ts', import.meta.url), 'utf8');

function componentsTheCompilerAllows(): string[] {
	const list = compilerSource.match(/export const CARD_COMPONENTS = \[([^\]]*)\]/)?.[1] ?? '';
	return [...list.matchAll(/"([A-Za-z]+)"/g)].map((match) => match[1]);
}

describe('the components a card may use are one list', () => {
	test('the messenger draws every component the agent is allowed to put in a card, and no other', () => {
		const drawn: string[] = [...CARD_COMPONENT_NAMES];
		expect(drawn.sort()).toEqual(componentsTheCompilerAllows().sort());
	});
});
