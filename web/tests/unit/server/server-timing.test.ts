import { describe, expect, test } from 'bun:test';
import { createServerTiming, formatServerTiming } from '../../../src/lib/server/server-timing';

describe('server-timing', () => {
	test('measures async stages and attaches an RFC 6797 Server-Timing header including total', async () => {
		let tick = 100;
		const timing = createServerTiming(() => tick);

		const result = await timing.measure(
			'auth',
			async () => {
				tick += 12.34;
				return 'ok';
			},
			'local jwt'
		);
		expect(result).toBe('ok');

		await timing.measure('record', async () => {
			tick += 45.67;
		});

		const response = timing.attach(new Response('hello'));
		expect(response.headers.get('Server-Timing')).toBe(
			'auth;dur=12.3;desc="local jwt", record;dur=45.7, total;dur=58.0'
		);
	});

	test('records timing even when the measured work throws', async () => {
		let tick = 0;
		const timing = createServerTiming(() => tick);

		await expect(
			timing.measure('host', async () => {
				tick += 25;
				throw new Error('offline');
			})
		).rejects.toThrow('offline');

		expect(timing.entries()).toEqual([{ name: 'host', durationMs: 25 }]);
	});

	test('merges with an existing Server-Timing header and sanitizes tokens/descriptions', () => {
		const timing = createServerTiming(() => 10);
		timing.record('db query', 4.25, 'quoted "desc"\nline');
		const base = new Response('ok', { headers: { 'Server-Timing': 'edge;dur=1.0' } });
		const attached = timing.attach(base);
		expect(attached.headers.get('Server-Timing')).toBe(
			'edge;dur=1.0, db_query;dur=4.3;desc="quoted  desc line", total;dur=0.0'
		);
		expect(formatServerTiming([{ name: 'x', durationMs: -5 }])).toBe('x;dur=0.0');
	});
});
