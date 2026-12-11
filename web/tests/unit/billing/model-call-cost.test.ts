import { describe, expect, test } from 'bun:test';
import { costOfAnswer, creditsOfCost, dollarsPerCreditOf, streamCostReader } from '../../../src/lib/server/model-gateway/model-call-cost';

describe('what a model call costs in credits', () => {
	test('a credit is the dollars the deployment prices it at, and a part of one is a whole one', () => {
		expect(creditsOfCost(2, 1)).toBe(2);
		expect(creditsOfCost(2.5, 1)).toBe(3);
		expect(creditsOfCost(0.0000001, 1)).toBe(1);
		expect(creditsOfCost(0, 1)).toBe(0);
	});

	test('a deployment that prices no credit names no price', () => {
		expect(dollarsPerCreditOf('2')).toBe(2);
		expect(dollarsPerCreditOf(undefined)).toBeNull();
		expect(dollarsPerCreditOf('')).toBeNull();
		expect(dollarsPerCreditOf('0')).toBeNull();
		expect(dollarsPerCreditOf('two')).toBeNull();
	});

	test('the cost is read from an answer OpenRouter gave at once, in each format it answers', () => {
		expect(costOfAnswer({ choices: [], usage: { total_tokens: 10, cost: 0.004 } })).toBe(0.004);
		expect(costOfAnswer({ type: 'message', content: [], usage: { input_tokens: 3, output_tokens: 5, cost: 0.006 } })).toBe(0.006);
		expect(costOfAnswer({ object: 'response', output: [], usage: { input_tokens: 3, cost: 0.007 } })).toBe(0.007);
		expect(costOfAnswer({ choices: [] })).toBeNull();
	});

	test('the cost is read from the usage chunk at the end of a stream, however it was split', () => {
		const reader = streamCostReader();
		const stream =
			'data: {"choices":[{"delta":{"content":"안녕"}}]}\n\n' +
			': OPENROUTER PROCESSING\n\n' +
			'data: {"choices":[],"usage":{"total_tokens":42,"cost":0.0215}}\n\n' +
			'data: [DONE]\n\n';
		for (let start = 0; start < stream.length; start += 7) reader.read(stream.slice(start, start + 7));
		expect(reader.cost()).toBe(0.0215);
	});

	test('the cost of a Messages stream is the one its closing delta carries', () => {
		const reader = streamCostReader();
		reader.read(
			'event: message_start\ndata: {"type":"message_start","message":{"usage":{"input_tokens":12,"cost":null}}}\n\n' +
				'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":"hi"}}\n\n' +
				'event: message_delta\ndata: {"type":"message_delta","usage":{"output_tokens":9,"cost":0.0031}}\n\n' +
				'event: message_stop\ndata: {"type":"message_stop"}\n\n'
		);
		expect(reader.cost()).toBe(0.0031);
	});

	test('the cost of a Responses stream is the one its completed response carries', () => {
		const reader = streamCostReader();
		reader.read(
			'event: response.output_text.delta\ndata: {"type":"response.output_text.delta","delta":"hi"}\n\n' +
				'event: response.completed\ndata: {"type":"response.completed","response":{"usage":{"total_tokens":20,"cost":0.0042}}}\n\n'
		);
		expect(reader.cost()).toBe(0.0042);
	});

	test('a stream that ends without a usage chunk has no cost', () => {
		const reader = streamCostReader();
		reader.read('data: {"choices":[{"delta":{"content":"hi"}}]}\n\ndata: [DONE]\n\n');
		expect(reader.cost()).toBeNull();
	});
});
