import { afterEach, describe, expect, test } from 'bun:test';
import { openRouterGenerationCost } from '../../../src/lib/server/model-gateway/generation-cost';
import { createMockFetch } from '../test-fetch';

const originalFetch = globalThis.fetch;
const noPause = async () => {};

afterEach(() => {
	globalThis.fetch = originalFetch;
});

function openRouterRecordingAfter(lookupsBeforeRecorded: number, heard: string[]): void {
	globalThis.fetch = createMockFetch(async (input, options) => {
		const request = new Request(input, options);
		heard.push(`${request.url} ${request.headers.get('authorization')}`);
		if (heard.length <= lookupsBeforeRecorded) return Response.json({ error: { code: 404 } }, { status: 404 });
		return Response.json({ data: { id: 'gen-1', total_cost: 0.0024 } });
	});
}

describe('what OpenRouter recorded for a generation', () => {
	test('is asked again until the generation is recorded, with the deployment key', async () => {
		const heard: string[] = [];
		openRouterRecordingAfter(2, heard);

		expect(await openRouterGenerationCost('sk-or-illustrative', noPause)('gen-1')).toBe(0.0024);
		expect(heard).toEqual(Array(3).fill('https://openrouter.ai/api/v1/generation?id=gen-1 Bearer sk-or-illustrative'));
	});

	test('is no cost when the generation is never recorded', async () => {
		const heard: string[] = [];
		openRouterRecordingAfter(Number.POSITIVE_INFINITY, heard);

		expect(await openRouterGenerationCost('sk-or-illustrative', noPause)('gen-1')).toBeNull();
		expect(heard.length).toBeGreaterThan(1);
	});

	test('waits less in all than the thirty seconds a worker keeps running after its caller leaves', async () => {
		const pauses: number[] = [];
		openRouterRecordingAfter(Number.POSITIVE_INFINITY, []);

		await openRouterGenerationCost('sk-or-illustrative', async (milliseconds) => {
			pauses.push(milliseconds);
		})('gen-1');

		expect(pauses.reduce((sum, milliseconds) => sum + milliseconds, 0)).toBeLessThan(30_000);
	});
});
