import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'bun:test';
import { publicAPIPermissions } from '../../src/lib/public-api-permission';

const ladder = readFileSync(
	join(import.meta.dir, '..', '..', '..', 'internal', 'capabilities', 'public_permission.go'),
	'utf8'
);

function goConstant(name: string): string {
	const declared = new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`).exec(ladder);
	if (!declared) throw new Error(`public_permission.go no longer declares ${name}`);
	return declared[1];
}

function permissionsTheHostKnows(): string[] {
	const returned = /func PublicPermissions\(\) \[\]string \{\s*return \[\]string\{([^}]*)\}/.exec(ladder);
	if (!returned) throw new Error('PublicPermissions no longer returns a literal slice');
	return returned[1]
		.split(',')
		.map((entry) => entry.trim())
		.filter((entry) => entry.length > 0)
		.map(goConstant);
}

describe('the permissions a key may carry are the list the host keeps', () => {
	test('the web copy names exactly what PublicPermissions returns, in order', () => {
		expect([...publicAPIPermissions].map(String)).toEqual(permissionsTheHostKnows());
	});

	test('the ladder the host reads is the one this app offers', () => {
		expect(permissionsTheHostKnows()).toEqual(['read', 'write', 'delete']);
	});
});
