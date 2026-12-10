import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { z } from 'zod';

import commandSet from '../../../internal/commandline/commands.json';
import { browserToolDefinitions } from '../../src/lib/server/public-api/catalog/browser';
import { desktopPrograms, desktopToolDefinitions } from '../../src/lib/server/public-api/catalog/desktop';

import type { CapabilityToolDefinition } from '../../src/lib/server/public-api/catalog/definition';

type CommandLists = { read: string[]; act: string[] };

const programs: Record<string, CommandLists> = commandSet.programs;

const browserSkill = readFileSync(
	new URL('../../../assets/blueclaw-workspace/.agents/skills/agent-browser/SKILL.md', import.meta.url),
	'utf8'
);

const firstWordOfACommandLine = /\[\s*"([^"\s]+)"/g;

function descriptionsIn(node: unknown): string[] {
	if (Array.isArray(node)) return node.flatMap(descriptionsIn);
	if (typeof node !== 'object' || node === null) return [];
	return Object.entries(node).flatMap(([key, value]) =>
		key === 'description' && typeof value === 'string' ? [value] : descriptionsIn(value)
	);
}

function textsOf(definitions: CapabilityToolDefinition[]): string[] {
	return definitions.flatMap((definition) => [definition.description, ...descriptionsIn(z.toJSONSchema(definition.inputSchema))]);
}

function commandWordsIn(texts: string[]): string[] {
	return texts.flatMap((text) => [...text.matchAll(firstWordOfACommandLine)].map((match) => match[1]));
}

function commandsOf(programNames: readonly string[]): Set<string> {
	return new Set(programNames.flatMap((name) => [...programs[name].read, ...programs[name].act]));
}

const sources = [
	{ name: 'the browser tools', texts: textsOf(browserToolDefinitions), programNames: ['agent-browser'] },
	{ name: 'the agent-browser skill', texts: [browserSkill], programNames: ['agent-browser'] },
	{ name: 'the desktop tools', texts: textsOf(desktopToolDefinitions), programNames: desktopPrograms }
];

describe('a command line a description shows', () => {
	for (const { name, texts, programNames } of sources) {
		test(`in ${name} starts with a command ${programNames.join(' or ')} runs`, () => {
			const words = commandWordsIn(texts);
			const known = commandsOf(programNames);
			expect(words.length).toBeGreaterThan(0);
			expect(words.filter((word) => !known.has(word))).toEqual([]);
		});
	}
});
