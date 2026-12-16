import { describe, expect, test } from 'bun:test';
import { callIDOfLink, callPathOf } from '../../src/lib/calls/call-link';

const callID = '0b6f5c1e-3d2a-4c7b-9e8f-1a2b3c4d5e6f';
const origin = 'https://intern.kim';

describe('a call link', () => {
	test('names its call under the company it was posted from', () => {
		expect(callIDOfLink(`${origin}/example-company/call/${callID}`, origin)).toBe(callID);
	});

	test('names nothing on another site', () => {
		expect(callIDOfLink(`https://elsewhere.example.test/example-company/call/${callID}`, origin)).toBeNull();
	});

	test('names nothing when the path only begins like a call', () => {
		expect(callIDOfLink(`${origin}/example-company/call/${callID}/extra`, origin)).toBeNull();
		expect(callIDOfLink(`${origin}/example-company/call/not-an-id`, origin)).toBeNull();
		expect(callIDOfLink('not a link', origin)).toBeNull();
	});

	test('opens in the company the reader is in', () => {
		expect(callPathOf('/example-company/messenger', callID)).toBe(`/example-company/call/${callID}`);
	});
});
