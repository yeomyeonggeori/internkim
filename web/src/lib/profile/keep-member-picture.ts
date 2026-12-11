import { memberAccessToken } from '$lib/public-api-call';
import type { AccountListing } from '$lib/stores/person-picture.svelte';
import { acceptedMemberPicture, memberPicturePath } from './member-picture';

const answeredKey = 'internkim.member-picture-answered';
const checkedAtKey = 'internkim.member-picture-checked-at';
export const checkCooldownMs = 24 * 60 * 60 * 1000;

export type AccountPicture = { readable: string; listing: AccountListing };

export type PictureSource = { kind: 'messenger'; readable: string } | { kind: 'drawn' } | { kind: 'unread' };

export function pictureSourceOf(accounts: AccountPicture[]): PictureSource {
	const readable = accounts.find((account) => account.readable !== '')?.readable;
	if (readable) return { kind: 'messenger', readable };
	if (accounts.length === 0) return { kind: 'drawn' };
	if (accounts.some((account) => account.listing === 'with-picture')) return { kind: 'unread' };
	if (accounts.some((account) => account.listing === 'without-picture')) return { kind: 'drawn' };
	return { kind: 'unread' };
}

export class MessengerPictureUnread extends Error {
	constructor(owner: string) {
		super(`the messenger picture of ${owner} could not be read yet, so the kept member picture is left as it is`);
		this.name = 'MessengerPictureUnread';
	}
}

export async function keepMemberPicture(email: string, now: number = Date.now()): Promise<void> {
	const owner = email.trim().toLowerCase();
	if (!owner || wasCheckedRecently(owner, now)) return;

	const source =
		(await messengerPictureOf(owner)) ??
		(await (await import('$lib/avatar-gradient/drawn-picture')).drawnPictureOf(owner));
	const answer = `${owner}:${await fingerprintOf(source)}`;
	if (wasAnswered(answer)) {
		rememberCheckedAt(owner, now);
		return;
	}

	const { pictureEveryBrowserShows } = await import('$lib/files/heic-picture');
	const picture = await pictureEveryBrowserShows(source);
	const carried = new FormData();
	carried.set('file', new File([picture], 'picture', { type: picture.type }));
	const response = await fetch(`/api/v1${memberPicturePath}`, {
		method: 'POST',
		headers: { Authorization: `Bearer ${await memberAccessToken()}` },
		body: carried
	});
	if (!response.ok) {
		const said = (await response.text()).trim();
		throw new Error(said || `the member picture endpoint answered ${response.status}`);
	}
	rememberAnswered(answer);
	rememberCheckedAt(owner, now);
}

async function messengerPictureOf(owner: string): Promise<Blob | null> {
	const { accountsHeldBy, fetchMessengerDirectory } = await import('$lib/messenger/messenger-directory');
	const accounts = accountsHeldBy({ email: owner }, await fetchMessengerDirectory());
	const { personPicture } = await import('$lib/stores/person-picture.svelte');
	await personPicture.rememberExternals(accounts);
	const source = pictureSourceOf(
		accounts.map((externalID) => ({
			readable: personPicture.pictureOfExternal(externalID),
			listing: personPicture.listingOf(externalID)
		}))
	);
	if (source.kind === 'unread') throw new MessengerPictureUnread(owner);
	if (source.kind === 'drawn') return null;
	const response = await fetch(source.readable);
	if (!response.ok) throw new Error(`the kept messenger picture answered ${response.status}`);
	return acceptedMemberPicture(await response.blob());
}

async function fingerprintOf(picture: Blob): Promise<string> {
	const digest = await crypto.subtle.digest('SHA-256', await picture.arrayBuffer());
	return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

function readCheckedAtMap(): Record<string, number> {
	try {
		const raw = localStorage.getItem(checkedAtKey);
		if (!raw) return {};
		const parsed: unknown = JSON.parse(raw);
		if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
		const map: Record<string, number> = {};
		for (const [key, value] of Object.entries(parsed)) {
			if (typeof value === 'number' && Number.isFinite(value)) map[key] = value;
		}
		return map;
	} catch {
		return {};
	}
}

function wasCheckedRecently(owner: string, now: number): boolean {
	const checkedAt = readCheckedAtMap()[owner];
	return typeof checkedAt === 'number' && now >= checkedAt && now - checkedAt < checkCooldownMs;
}

function rememberCheckedAt(owner: string, now: number): void {
	try {
		const map = readCheckedAtMap();
		map[owner] = now;
		localStorage.setItem(checkedAtKey, JSON.stringify(map));
	} catch {
		return;
	}
}

function wasAnswered(answer: string): boolean {
	try {
		return localStorage.getItem(answeredKey) === answer;
	} catch {
		return false;
	}
}

function rememberAnswered(answer: string): void {
	try {
		localStorage.setItem(answeredKey, answer);
	} catch {
		return;
	}
}
