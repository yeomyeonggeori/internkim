import { describe, expect, test } from 'bun:test';
import { confirmKeptAttachments, diskQuestionOf, type KeptAttachmentRecord } from './kept-attachments';

const held = 'a'.repeat(64);
const missing = 'b'.repeat(64);

function recordAsking(due: string[]): KeptAttachmentRecord & { confirmed: string[][] } {
	const confirmed: string[][] = [];
	return {
		confirmed,
		digestsToConfirm: async () => due,
		held: async (digests) => {
			confirmed.push(digests);
			return digests.length;
		}
	};
}

describe('confirming kept attachments', () => {
	test('tells the record only the digests the disk holds', async () => {
		const record = recordAsking([held, missing]);
		expect(await confirmKeptAttachments(record, async () => [held])).toBe(1);
		expect(record.confirmed).toEqual([[held]]);
	});

	test('tells the record nothing when the disk holds none of them', async () => {
		const record = recordAsking([missing]);
		expect(await confirmKeptAttachments(record, async () => [])).toBe(0);
		expect(record.confirmed).toEqual([]);
	});

	test('does not ask the disk when nothing is due', async () => {
		let asked = false;
		await confirmKeptAttachments(recordAsking([]), async () => {
			asked = true;
			return [];
		});
		expect(asked).toBe(false);
	});

	test('a disk that does not answer confirms nothing', async () => {
		const record = recordAsking([held]);
		const unanswered = diskQuestionOf(async () => new Response('admind is restarting', { status: 503 }));
		await expect(confirmKeptAttachments(record, unanswered)).rejects.toThrow('503');
		expect(record.confirmed).toEqual([]);
	});

	test('reads the digests admind says it holds', async () => {
		const asked: string[] = [];
		const question = diskQuestionOf(async (body) => {
			asked.push(body);
			return Response.json({ held: [held] });
		});
		expect(await question([held, missing])).toEqual([held]);
		expect(JSON.parse(asked[0])).toEqual({ digests: [held, missing] });
	});
});
