import { describe, expect, test } from 'bun:test';
import { meetingIDOfLink, meetingPathOf } from '../../src/lib/meetings/meeting-link';

const meetingID = '0b6f5c1e-3d2a-4c7b-9e8f-1a2b3c4d5e6f';
const origin = 'https://intern.kim';

describe('a meeting link', () => {
	test('names its meeting under the company it was posted from', () => {
		expect(meetingIDOfLink(`${origin}/example-company/meeting/${meetingID}`, origin)).toBe(meetingID);
	});

	test('names nothing on another site', () => {
		expect(meetingIDOfLink(`https://elsewhere.example.test/example-company/meeting/${meetingID}`, origin)).toBeNull();
	});

	test('names nothing when the path only begins like a meeting', () => {
		expect(meetingIDOfLink(`${origin}/example-company/meeting/${meetingID}/extra`, origin)).toBeNull();
		expect(meetingIDOfLink(`${origin}/example-company/meeting/not-an-id`, origin)).toBeNull();
		expect(meetingIDOfLink('not a link', origin)).toBeNull();
	});

	test('opens in the company the reader is in', () => {
		expect(meetingPathOf('/example-company/messenger', meetingID)).toBe(`/example-company/meeting/${meetingID}`);
	});
});
