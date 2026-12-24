import { afterAll } from 'bun:test';
import { chmodSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const writableByEveryAccount = 0o1777;

const runDirectory = mkdtempSync(join(tmpdir(), 'bun-'));
chmodSync(runDirectory, writableByEveryAccount);
process.env.TMPDIR = runDirectory;

afterAll(() => rmSync(runDirectory, { recursive: true, force: true }));
