import { describe, expect, test } from 'bun:test';
import { dayPeriodOf } from '$lib/components/channel/session-greeting';
import { givenNameOf } from '$lib/person-name';

describe('the Intern Kim greeting', () => {
	test('names the part of the day', () => {
		expect([dayPeriodOf(0), dayPeriodOf(11), dayPeriodOf(12), dayPeriodOf(17), dayPeriodOf(18), dayPeriodOf(23)]).toEqual(['morning', 'morning', 'afternoon', 'afternoon', 'evening', 'evening']);
	});

	test('calls a person by the given name the record holds first', () => {
		expect(givenNameOf('동하 이')).toBe('동하');
		expect(givenNameOf('John Michael Smith')).toBe('John Michael');
		expect(givenNameOf('이샘플')).toBe('이샘플');
	});
});
