import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

const sourceRoot = new URL('../../../src/', import.meta.url);

type IconPair = { module: string; icons: string[]; scope: (path: string) => boolean };

const pairs: IconPair[] = [
	{ module: 'lib/session-icons.ts', icons: ['log-in', 'log-out'], scope: () => true },
	{
		module: 'lib/attendance/clock-icons.ts',
		icons: ['briefcase', 'house', 'map-pin', 'log-in', 'log-out'],
		scope: (path) => path.startsWith('routes/attendance/') || path.startsWith('lib/attendance/') || path === 'lib/components/app-rail-attendance-item.svelte'
	}
];

function sourceFiles(): string[] {
	return [...new Bun.Glob('**/*.{svelte,ts}').scanSync({ cwd: sourceRoot.pathname })];
}

function importsIcon(path: string, icon: string): boolean {
	return readFileSync(new URL(path, sourceRoot), 'utf8').includes(`@lucide/svelte/icons/${icon}'`);
}

describe('paired action icons come from one place', () => {
	for (const pair of pairs) {
		test(`${pair.icons.join(', ')} are taken from ${pair.module}`, () => {
			const strays = sourceFiles()
				.filter((path) => path !== pair.module && pair.scope(path))
				.flatMap((path) => pair.icons.filter((icon) => importsIcon(path, icon)).map((icon) => `${path} imports ${icon}`));
			expect(strays).toEqual([]);
		});
	}
});
