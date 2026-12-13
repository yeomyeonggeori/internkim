import { describe, expect, test } from 'bun:test';
import {
	digestInURL,
	MessengerAnswered,
	PersonPictures,
	pictureOf,
	type PersonPictureSources
} from './person-picture';

const pictureAnswer = { status: 200, body: { image: { dataURL: 'data:image/png;base64,AQID' } } };
const digest = 'a'.repeat(64);
const namedPicture = `https://relay.example.com/media/${digest}.png`;
const actor = { kind: 'buzz-secret', secret: 's1' };

function sourcesWith(overrides: Partial<PersonPictureSources> = {}) {
	const asked: Record<string, unknown>[] = [];
	const kept: { bytes: number[]; contentType: string }[] = [];
	const lookedFor: string[] = [];
	const sources: PersonPictureSources = {
		keptAlready: async (wanted) => {
			lookedFor.push(wanted);
			return null;
		},
		askChatd: async (_capability, body) => {
			asked.push(body);
			return pictureAnswer;
		},
		keep: async (bytes, contentType) => {
			kept.push({ bytes: [...bytes], contentType });
			return 'company/shared/person-picture/digest.png';
		},
		...overrides
	};
	return { sources, asked, kept, lookedFor };
}

describe('the kept copy of a picture', () => {
	test('one the company already holds is named without the messenger being asked', async () => {
		const held = sourcesWith({ keptAlready: async () => 'company/shared/person-picture/held.png' });
		const path = await new PersonPictures(held.sources).keptPathOf({ externalID: 'npub-member', avatarURL: namedPicture, actor });
		expect(path).toBe('company/shared/person-picture/held.png');
		expect(held.asked).toHaveLength(0);
	});

	test('one the company has never seen is read as the asker and kept', async () => {
		const held = sourcesWith();
		const path = await new PersonPictures(held.sources).keptPathOf({ externalID: 'npub-member', avatarURL: namedPicture, actor });
		expect(path).toBe('company/shared/person-picture/digest.png');
		expect(held.lookedFor).toEqual([digest]);
		expect(held.asked).toEqual([{ actor, externalID: 'npub-member' }]);
		expect(held.kept).toEqual([{ bytes: [1, 2, 3], contentType: 'image/png' }]);
	});

	test('a person who set no picture has none, and nothing is kept', async () => {
		const held = sourcesWith({ askChatd: async () => ({ status: 200, body: { image: null } }) });
		expect(await new PersonPictures(held.sources).keptPathOf({ externalID: 'npub-member', avatarURL: '', actor })).toBe('');
		expect(held.kept).toHaveLength(0);
	});

	test('a messenger that could not hand it over is answered with the status it gave', async () => {
		const held = sourcesWith({ askChatd: async () => ({ status: 502, body: { error: 'buzz answered 401 for the picture' } }) });
		const read = new PersonPictures(held.sources).keptPathOf({ externalID: 'npub-member', avatarURL: namedPicture, actor });
		await expect(read).rejects.toBeInstanceOf(MessengerAnswered);
		await expect(read).rejects.toMatchObject({ status: 502, message: 'person.picture answered 502' });
	});
});

describe('digestInURL', () => {
	test('reads the hash a blossom media url is named by, with or without an extension', () => {
		expect(digestInURL(namedPicture)).toBe(digest);
		expect(digestInURL(`https://relay.example.com/media/${digest}`)).toBe(digest);
	});

	test('names nothing for a url that is not addressed by content', () => {
		expect(digestInURL('https://example.com/avatars/me.png')).toBe('');
		expect(digestInURL('not a url')).toBe('');
		expect(digestInURL('')).toBe('');
	});
});

describe('pictureOf', () => {
	test('reads the type and bytes out of a data url', () => {
		expect(pictureOf(pictureAnswer.body)).toEqual({ contentType: 'image/png', bytes: new Uint8Array([1, 2, 3]) });
	});

	test('refuses an answer that carries no data url', () => {
		expect(pictureOf({ image: { dataURL: 'https://example.com/a.png' } })).toBeNull();
		expect(pictureOf(null)).toBeNull();
	});
});
