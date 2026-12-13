import { describe, expect, test } from 'bun:test';
import { answerByteLength, largestPictureBytes, oversizeNotice } from './answer-size';
import { answer } from './gateway-connector';
import { largestMessageTheGatewayReceives } from '../../workers/connection-gateway/src/host-protocol';

describe('oversizeNotice', () => {
	test('an ordinary answer passes through untouched', () => {
		expect(oversizeNotice(answer('a', 200, { channels: ['general'] }))).toBeNull();
	});

	test('measures the very message the relay sends', () => {
		const sent = answer('a', 200, { text: '가' });
		expect(answerByteLength(sent)).toBe(new TextEncoder().encode(JSON.stringify(sent)).byteLength);
	});

	test('multi-byte characters are counted as bytes, not characters', () => {
		expect(answerByteLength(answer('a', 200, { text: '가'.repeat(100) }))).toBeGreaterThan(300);
	});

	test('the refusal itself fits the gateway', () => {
		const notice = oversizeNotice(answer('a', 200, { text: '가'.repeat(largestMessageTheGatewayReceives / 3) }));
		expect(notice?.status).toBe(413);
		expect(answerByteLength(notice ?? answer('a', 200, null))).toBeLessThan(1_000);
	});
});

describe('largestPictureBytes', () => {
	test('a picture that large still fits the gateway once written in base64', () => {
		const dataURL = `data:image/png;base64,${Buffer.alloc(largestPictureBytes).toString('base64')}`;
		expect(oversizeNotice(answer('a', 200, { image: { dataURL } }))).toBeNull();
	});
});
