import { describe, expect, test } from 'bun:test';
import { positiveNumberSetting } from './settings';

describe('positiveNumberSetting', () => {
	test('an unset variable takes the fallback', () => {
		expect(positiveNumberSetting('ARRIVALS_PORT', undefined, 18_091)).toBe(18_091);
	});

	test('a variable left empty takes the fallback, never zero', () => {
		expect(positiveNumberSetting('ARRIVALS_PORT', '', 18_091)).toBe(18_091);
		expect(positiveNumberSetting('ARRIVALS_PORT', '  ', 18_091)).toBe(18_091);
	});

	test('a number is read, with the whitespace an env file leaves', () => {
		expect(positiveNumberSetting('ARRIVALS_PORT', ' 18092 ', 18_091)).toBe(18_092);
	});

	test('a value that is not a number stops the boot instead of becoming NaN', () => {
		expect(() => positiveNumberSetting('ARRIVALS_PORT', '1MB', 18_091)).toThrow(
			'ARRIVALS_PORT must be a positive number, not "1MB"'
		);
	});

	test('zero and below stop the boot, because they refuse every answer', () => {
		expect(() => positiveNumberSetting('ARRIVALS_PORT', '0', 18_091)).toThrow();
		expect(() => positiveNumberSetting('ARRIVALS_PORT', '-1', 18_091)).toThrow();
	});
});
