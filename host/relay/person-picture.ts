import type { ActorCredential } from './forward';

export const personPictureKind = 'person-picture';

const pictureCapability = 'person.picture';

export type PersonPictureSources = {
	keptAlready: (digest: string) => Promise<string | null>;
	askChatd: (capability: string, body: Record<string, unknown>) => Promise<{ status: number; body: unknown }>;
	keep: (bytes: Uint8Array, contentType: string) => Promise<string>;
};

export type PictureRequest = { externalID: string; avatarURL: string; actor: ActorCredential };

export class MessengerAnswered extends Error {
	constructor(
		readonly status: number,
		message: string
	) {
		super(message);
	}
}

// A person's picture is the object in the company's bucket that its bytes hash
// to. The messenger names a picture by that same hash (Blossom BUD-02), so one
// the company has kept is found by its name alone, and the messenger is read
// only for bytes the company has never seen.
export class PersonPictures {
	constructor(private readonly sources: PersonPictureSources) {}

	async keptPathOf(request: PictureRequest): Promise<string> {
		const digest = digestInURL(request.avatarURL);
		if (digest) {
			const kept = await this.sources.keptAlready(digest);
			if (kept) return kept;
		}
		const answer = await this.sources.askChatd(pictureCapability, {
			actor: request.actor,
			externalID: request.externalID
		});
		if (answer.status >= 300) {
			throw new MessengerAnswered(answer.status, `${pictureCapability} answered ${answer.status}`);
		}
		const picture = pictureOf(answer.body);
		if (!picture) return '';
		return this.sources.keep(picture.bytes, picture.contentType);
	}
}

export function digestInURL(url: string): string {
	if (!url) return '';
	let lastSegment: string;
	try {
		lastSegment = new URL(url).pathname.split('/').at(-1) ?? '';
	} catch {
		return '';
	}
	const beforeExtension = lastSegment.split('.')[0] ?? '';
	return /^[a-f0-9]{64}$/.test(beforeExtension) ? beforeExtension : '';
}

export function pictureOf(body: unknown): { bytes: Uint8Array; contentType: string } | null {
	const dataURL = (body as { image?: { dataURL?: unknown } | null } | null)?.image?.dataURL;
	if (typeof dataURL !== 'string') return null;
	const parsed = /^data:([^;,]+);base64,(.+)$/.exec(dataURL);
	if (!parsed) return null;
	return { contentType: parsed[1], bytes: new Uint8Array(Buffer.from(parsed[2], 'base64')) };
}
