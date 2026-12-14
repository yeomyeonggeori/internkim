import { acceptedMemberPicture } from './member-picture';
import { sendMemberPicture } from './send-member-picture';

const answeredKey = 'internkim.member-picture-answered';
const checkedAtKey = 'internkim.member-picture-checked-at';
export const checkCooldownMs = 24 * 60 * 60 * 1000;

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

	await sendMemberPicture(source);
	rememberAnswered(answer);
	rememberCheckedAt(owner, now);
}

async function messengerPictureOf(owner: string): Promise<Blob | null> {
	const [{ accountsHeldBy, fetchMessengerDirectory }, { fetchMessengerAccounts }] = await Promise.all([
		import('$lib/messenger/messenger-directory'),
		import('$lib/messenger/messenger-accounts')
	]);
	const [directory, accounts] = await Promise.all([fetchMessengerDirectory(), fetchMessengerAccounts()]);
	const held = accountsHeldBy({ email: owner }, directory);
	if (held.length === 0) return null;
	const listed = accounts.people.filter((person) => held.includes(person.externalID));
	if (listed.length === 0) throw new MessengerPictureUnread(owner);
	const avatarURL = listed.find((person) => person.avatarURL)?.avatarURL;
	return avatarURL ? messengerPictureAt(avatarURL) : null;
}

async function messengerPictureAt(avatarURL: string): Promise<Blob> {
	const { signedMessengerPicture } = await import('$lib/messenger/messenger-api');
	const response = await fetch(await signedMessengerPicture(avatarURL));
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