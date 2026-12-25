import { readdirSync, readFileSync } from 'node:fs';
import { expect, test } from 'bun:test';
import { ticketMinutes } from '../../src/routes/settings/setup/verified-box';

const migrations = '../supabase/migrations';

test('setup keeps a verified box for as long as the record keeps its ticket', () => {
	const lifetimes = readdirSync(migrations)
		.toSorted()
		.flatMap((name) => [...readFileSync(`${migrations}/${name}`, 'utf8').matchAll(/ticket_lifetime constant interval := interval '(\d+) minutes'/g)])
		.map(([, minutes]) => Number(minutes));
	expect(lifetimes.at(-1)).toBe(ticketMinutes);
});
