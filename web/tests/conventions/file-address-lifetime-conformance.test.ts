import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'bun:test';
import { guestReadableForSeconds, readableForSeconds } from '../../src/lib/file-store/address';

type LifetimeStatement = { page: string; phrase: string; statedSeconds: number; lifetimeSeconds: number };

const repositoryRoot = join(import.meta.dir, '../../..');
const hour = 60 * 60;
const minute = 60;

const statements: LifetimeStatement[] = [
	{ page: 'docs/data-room/access.mdx', phrase: 'Original download URLs expire within one minute.', statedSeconds: minute, lifetimeSeconds: guestReadableForSeconds },
	{ page: 'docs/data-room/access.ko.mdx', phrase: '원본 다운로드 주소는 최대 1분 뒤 만료됩니다.', statedSeconds: minute, lifetimeSeconds: guestReadableForSeconds },
	{ page: 'docs/what-lives-where.mdx', phrase: 'an address that opens its copy for an hour', statedSeconds: hour, lifetimeSeconds: readableForSeconds },
	{ page: 'docs/what-lives-where.ko.mdx', phrase: '한 시간 동안 사본을', statedSeconds: hour, lifetimeSeconds: readableForSeconds },
	{ page: 'docs/architecture.mdx', phrase: 'The address opens the copy for an hour', statedSeconds: hour, lifetimeSeconds: readableForSeconds },
	{ page: 'docs/architecture.ko.mdx', phrase: '그 주소는 가진 사람에게 한 시간 동안', statedSeconds: hour, lifetimeSeconds: readableForSeconds }
];

function proseOf(page: string): string {
	return readFileSync(join(repositoryRoot, page), 'utf8').replace(/\s+/g, ' ');
}

describe('a page that states how long a signed address lasts', () => {
	for (const statement of statements) {
		test(`${statement.page} says what the address it describes lasts`, () => {
			expect(proseOf(statement.page)).toContain(statement.phrase);
			expect(statement.lifetimeSeconds).toBe(statement.statedSeconds);
		});
	}
});
