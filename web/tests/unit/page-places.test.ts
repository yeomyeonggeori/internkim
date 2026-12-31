import { describe, expect, test } from 'bun:test';
import { noPlaces, placesOn } from '../../src/lib/components/page-places';

describe('the place a page shows', () => {
	test('is the top of what was just opened, and the place left behind after going back', () => {
		const list = placesOn(['list'], noPlaces, 0);
		const detail = placesOn(['list', 'detail'], list, 800);
		expect(detail.tops.at(-1)).toBe(0);
		expect(placesOn(['list'], detail, 120).tops).toEqual([800]);
	});

	test('is remembered at every level, also when a level is skipped on the way back', () => {
		const folder = placesOn(['root', 'folder'], placesOn(['root'], noPlaces, 0), 300);
		const inner = placesOn(['root', 'folder', 'inner'], folder, 500);
		expect(placesOn(['root', 'folder'], inner, 40).tops).toEqual([300, 500]);
		expect(placesOn(['root'], inner, 40).tops).toEqual([300]);
	});

	test('is the top of another list, whether it was changed in place or from a detail', () => {
		const inbox = placesOn(['inbox'], noPlaces, 0);
		expect(placesOn(['sent'], inbox, 800).tops).toEqual([0]);
		expect(placesOn(['sent'], placesOn(['inbox', 'mail'], inbox, 800), 40).tops).toEqual([0]);
	});

	test('keeps the list place while the detail moves on to the next one', () => {
		const first = placesOn(['inbox', 'first'], placesOn(['inbox'], noPlaces, 0), 800);
		expect(placesOn(['inbox', 'second'], first, 200).tops).toEqual([800, 0]);
	});

	test('does not move when the same views are named again', () => {
		const list = placesOn(['list'], noPlaces, 0);
		expect(placesOn(['list'], list, 800)).toBe(list);
	});
});
