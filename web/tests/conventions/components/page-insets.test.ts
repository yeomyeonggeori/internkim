import { expect, test } from 'bun:test';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';

const sourceDirectory = new URL('../../../src/', import.meta.url).pathname;

const insetOwners = ['lib/components/page-bar.svelte', 'lib/components/page-scroll.svelte', 'lib/components/channel/channel.svelte'];

const handWrittenInset = /data-page-(?:bar|scroll)(?![\w'\]])|-mt-[[(]+(?:var\()?--app-safe-top/;

const componentFiles = readdirSync(sourceDirectory, { withFileTypes: true, recursive: true })
	.filter((entry) => entry.isFile() && entry.name.endsWith('.svelte'))
	.map((entry) => relative(sourceDirectory, join(entry.parentPath, entry.name)));

test('a screen leaves the status bar and ask field insets to PageBar and PageScroll', () => {
	const offenders = componentFiles
		.filter((file) => !insetOwners.includes(file))
		.filter((file) => handWrittenInset.test(readFileSync(join(sourceDirectory, file), 'utf8')));
	expect(offenders).toEqual([]);
});
