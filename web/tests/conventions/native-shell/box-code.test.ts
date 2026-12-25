import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'bun:test';
import { slugShape } from '$lib/company-path';
import { boxCodeFailures, boxCodePresenceMarker } from '$lib/native-shell/box-code';

const plugin = '../.dependency/internkim-app/src-tauri/plugins/box-code/src';
const reading = readFileSync(`${plugin}/reading.rs`, 'utf8');
const handedCode = readFileSync(`${plugin}/handed_code.rs`, 'utf8');
const boxAnswer = readFileSync('../internal/box/pairing_code_answer.go', 'utf8');
const boxHandOver = readFileSync('../internal/box/pairing_page_hand_over.go', 'utf8');

function only(source: string, pattern: RegExp): string {
	const found = source.match(pattern)?.[1];
	if (!found) throw new Error(`nothing matches ${pattern}`);
	return found;
}

describe('the box, the app and the page agree on how a code travels', () => {
	test('the app asks for the code where the box answers it', () => {
		expect(only(reading, /PAIRING_CODE_PATH: &str = "([^"]+)"/)).toBe(only(boxAnswer, /pairingCodePath = "([^"]+)"/));
	});

	test('the box opens the address the app follows', () => {
		const followed = `${only(handedCode, /SCHEME: &str = "([^"]+)"/)}:${only(handedCode, /PATH: &str = "([^"]+)"/)}`;
		expect(only(boxHandOver, /appHandOverAddress = "([^"]+)"/)).toBe(followed);
	});

	test('the box accepts the company addresses the web app gives out', () => {
		expect(only(boxHandOver, /companySlugShape = regexp\.MustCompile\(`([^`]+)`\)/)).toBe(slugShape.source);
	});

	test('the page looks for the marker the app announces', () => {
		expect(only(readFileSync(`${plugin}/lib.rs`, 'utf8'), /defineProperty\(window, '(\w+)'/)).toBe(boxCodePresenceMarker);
	});

	test('the page asks whether codes can be handed by the name the app answers with', () => {
		const answered = only(readFileSync(`${plugin}/lib.rs`, 'utf8'), /value: \{\{ (\w+):/);
		expect(only(readFileSync('src/lib/native-shell/box-code.ts', 'utf8'), /presenceSchema = z\.object\(\{ (\w+):/)).toBe(answered);
	});

	test('the page knows every reason the app gives', () => {
		const variants = only(reading, /pub enum ReadFailure \{([\s\S]*?)\n\}/).matchAll(/^    ([A-Z]\w+)/gm);
		const reasons = [...variants].map(([, name = '']) => name.charAt(0).toLowerCase() + name.slice(1));
		expect(reasons.toSorted()).toEqual([...boxCodeFailures].toSorted());
	});
});
