import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'bun:test';
import { hostRefusalOfAToolItLacks } from '$lib/server/public-api/tool-call';

const gateway = readFileSync(join(import.meta.dir, '..', '..', '..', '..', 'internal', 'admind', 'public_tool_gateway.go'), 'utf8');

test('the host refuses a tool it does not have in the words the app reads', () => {
	expect(gateway).toContain(`"${hostRefusalOfAToolItLacks}"`);
});
