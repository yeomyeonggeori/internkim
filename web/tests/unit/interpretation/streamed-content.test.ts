import { describe, expect, test } from 'bun:test';
import { streamedContentReader } from '../../../src/lib/server/model-gateway/streamed-content';

describe('the words of a streamed chat answer', () => {
	test('are read across chunks that split a line', () => {
		const reader = streamedContentReader();
		const first = reader.read('data: {"choices":[{"delta":{"content":"Hel"}}]}\ndata: {"choices":[{"del');
		const second = reader.read('ta":{"content":"lo"}}]}\n\ndata: [DONE]\n');
		expect(first + second + reader.end()).toBe('Hello');
	});
});
