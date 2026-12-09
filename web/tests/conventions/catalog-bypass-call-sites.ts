import { readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { everySourceFile, firstArgumentText, isBrowserReachable } from './browser-supabase-call-sites';

type CallSiteCounts = Record<string, Record<string, number>>;
type RecordedInventory = { operation: CallSiteCounts; allowed: Record<string, CallSiteCounts> };

const webRoot = join(import.meta.dir, '..', '..');
const sourceRoot = join(webRoot, 'src');
const inventoryPath = join(import.meta.dir, 'catalog-bypass-call-sites.json');
const bridgeCapabilityName = /(['"`])((?:person|directory)\.[a-z_]+(?:\.[a-z_]+)*)\1/g;
const hostRequest = /(?<![\w$.])(?<!function\s+)(adminApiFetch|fetch)\s*\(/g;
const hostAdminAddress = /^[`'"](?:\$\{adminBaseURL\}|\/[a-z-]+\/api\b)/;

function bridgeCapabilitiesIn(source: string): string[] {
	return [...source.matchAll(bridgeCapabilityName)].map((found) => found[2]);
}

function hostRequestsIn(source: string): string[] {
	return [...source.matchAll(hostRequest)].flatMap((found) => {
		const address = firstArgumentText(source, found.index + found[0].length - 1).replace(/\s+/g, ' ').trim();
		const [, callee] = found;
		if (callee === 'fetch' && !hostAdminAddress.test(address)) return [];
		return [`${callee}(${address})`];
	});
}

export function catalogBypassesIn(source: string): string[] {
	return [...bridgeCapabilitiesIn(source), ...hostRequestsIn(source)];
}

export function catalogBypassCallSites(): CallSiteCounts {
	const callSites: CallSiteCounts = {};
	for (const absolutePath of everySourceFile(sourceRoot)) {
		const path = relative(webRoot, absolutePath);
		if (!isBrowserReachable(path)) continue;
		for (const call of catalogBypassesIn(readFileSync(absolutePath, 'utf8'))) {
			callSites[path] ??= {};
			callSites[path][call] = (callSites[path][call] ?? 0) + 1;
		}
	}
	return callSites;
}

function isCallSiteCounts(value: unknown): value is CallSiteCounts {
	if (typeof value !== 'object' || value === null) return false;
	return Object.values(value).every(
		(calls) =>
			typeof calls === 'object' &&
			calls !== null &&
			Object.values(calls).every((count) => Number.isInteger(count))
	);
}

function isRecordedInventory(value: unknown): value is RecordedInventory {
	if (typeof value !== 'object' || value === null) return false;
	const { operation, allowed } = value as Record<string, unknown>;
	if (!isCallSiteCounts(operation)) return false;
	if (typeof allowed !== 'object' || allowed === null) return false;
	return Object.values(allowed).every(isCallSiteCounts);
}

export function recordedInventory(): RecordedInventory {
	const parsed: unknown = JSON.parse(readFileSync(inventoryPath, 'utf8'));
	if (!isRecordedInventory(parsed)) {
		throw new Error(`${inventoryPath} is not { operation, allowed } of file to call to count`);
	}
	return parsed;
}

export function recordedCallSites(): CallSiteCounts {
	const { operation, allowed } = recordedInventory();
	const merged: CallSiteCounts = {};
	for (const bucket of [operation, ...Object.values(allowed)]) {
		for (const [path, calls] of Object.entries(bucket)) {
			merged[path] ??= {};
			for (const [call, count] of Object.entries(calls)) {
				if (merged[path][call] !== undefined) {
					throw new Error(`${inventoryPath}: ${path} ${call} is recorded in more than one place`);
				}
				merged[path][call] = count;
			}
		}
	}
	return merged;
}
