import { describe, expect, test } from 'bun:test';
import {
	calendarAddInputSchema,
	calendarDeleteInputSchema,
	calendarUpdateInputSchema
} from '../../src/lib/server/public-api/catalog/tools';

const testdata = new URL('../../../internal/centralplane/testdata/', import.meta.url);

async function document(name: string): Promise<unknown> {
	return Bun.file(new URL(name, testdata)).json();
}

describe('the events the company computer writes through the record', () => {
	test('are inputs event_add accepts', async () => {
		expect(calendarAddInputSchema.safeParse(await document('event-add-input.json')).success).toBe(true);
	});

	test('are inputs event_update accepts', async () => {
		expect(calendarUpdateInputSchema.safeParse(await document('event-update-input.json')).success).toBe(true);
	});

	test('name the event to remove the way event_delete accepts', () => {
		expect(calendarDeleteInputSchema.safeParse({ eventHint: 'b5f0832c-5193-4f1c-88fd-9213f257229f' }).success).toBe(true);
	});
});
