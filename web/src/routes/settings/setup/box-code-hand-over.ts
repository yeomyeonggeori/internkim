import { z } from 'zod';
import { boxKeySchema, type EmptyBox } from '$lib/company/box';
import { appTakesHandedCodes, type HandedCode } from '$lib/native-shell/box-code';
import { isInsideTauriShell } from '$lib/native-shell/shell';

const waitingKey = 'internkim.box-waiting-for-its-code';
const waitingMilliseconds = 15 * 60_000;
const waitingSchema = z.object({ companySlug: z.string(), publicKey: boxKeySchema, until: z.number() });

type HandOverStorage = Pick<Storage, 'getItem' | 'setItem'>;
export type HandOverPlace = 'app' | 'browser' | 'nowhere';

export function handOverPlace(): HandOverPlace {
	if (!isInsideTauriShell()) return 'browser';
	return appTakesHandedCodes() ? 'app' : 'nowhere';
}

export function codePageAddress(box: EmptyBox, place: HandOverPlace, companySlug: string): string | null {
	const address = box.pairingPageAddresses.at(-1);
	if (!address) return null;
	const page = new URL(address);
	if (place === 'app') page.searchParams.set('to', 'app');
	if (place === 'browser' && companySlug) {
		page.searchParams.set('to', 'web');
		page.searchParams.set('company', companySlug);
	}
	return page.href;
}

export function waitForCodeOf(publicKey: string, companySlug: string, storage: HandOverStorage = localStorage, now = Date.now()): void {
	storage.setItem(waitingKey, JSON.stringify({ companySlug, publicKey, until: now + waitingMilliseconds }));
}

export function isAwaitedCode(handed: HandedCode, companySlug: string, storage: HandOverStorage = localStorage, now = Date.now()): boolean {
	const kept = storage.getItem(waitingKey);
	if (!kept) return false;
	const waiting = waitingSchema.safeParse(JSON.parse(kept));
	if (!waiting.success || waiting.data.until < now) return false;
	return waiting.data.publicKey === handed.publicKey && waiting.data.companySlug === companySlug;
}

export function codeInHash(hash: string): HandedCode | null {
	const carried = new URLSearchParams(hash.slice(1));
	const publicKey = carried.get('box');
	const code = carried.get('code');
	return publicKey && code ? { publicKey, code } : null;
}
