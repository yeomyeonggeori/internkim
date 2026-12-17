import { describe, expect, test } from 'bun:test';
import { Glob } from 'bun';

const repository = new URL('../../../', import.meta.url).pathname;
const directTaskWrite = /\.from\(\s*'task'\s*\)(?:\s*\.[a-zA-Z]+\([^()]*\))*?\s*\.(insert|update|delete|upsert)\(/g;
const goWriteMethod = /http\.Method(Delete|Patch|Post|Put)/;

async function filesMatching(pattern: string, directory: string): Promise<string[]> {
	return Array.fromAsync(new Glob(pattern).scan({ cwd: `${repository}${directory}` }), (path) => `${directory}/${path}`);
}

describe('the task table is written only through its functions, whose answers say what changed', () => {
	test('no web code writes the table itself', async () => {
		const offenders: string[] = [];
		for (const path of await filesMatching('**/*.{ts,svelte}', 'web/src')) {
			const text = await Bun.file(`${repository}${path}`).text();
			for (const match of text.matchAll(directTaskWrite)) offenders.push(`${path}: ${match[0].replace(/\s+/g, ' ')}`);
		}
		expect(offenders).toEqual([]);
	});

	test('no Go code writes the table, or calls its functions, past the record tools', async () => {
		const offenders: string[] = [];
		for (const path of await filesMatching('**/*.go', 'internal')) {
			if (path.endsWith('_test.go')) continue;
			const text = await Bun.file(`${repository}${path}`).text();
			if (text.includes('/rest/v1/task?') && goWriteMethod.test(text)) offenders.push(`${path}: writes /rest/v1/task`);
			if (text.includes('/rest/v1/rpc/') && /"task_(save|delete|crm_links_set)/.test(text)) offenders.push(`${path}: calls a task function`);
		}
		expect(offenders).toEqual([]);
	});
});
