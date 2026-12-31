import { describe, expect, test } from 'bun:test';
import { placesOn, type PagePlaces } from '../../src/lib/components/page-places';

const noPlaces: PagePlaces<number> = { views: [], places: [] };
const leftAt = (top: number) => () => top;

describe('the place a page shows', () => {
	test('is the top of what was just opened, and the place left behind after going back', () => {
		const list = placesOn(['list'], noPlaces, leftAt(0));
		const detail = placesOn(['list', 'detail'], list, leftAt(800));
		expect(detail.places.at(-1)).toBeUndefined();
		expect(placesOn(['list'], detail, leftAt(120)).places).toEqual([800]);
	});

	test('is remembered at every level, also when a level is skipped on the way back', () => {
		const folder = placesOn(['root', 'folder'], placesOn(['root'], noPlaces, leftAt(0)), leftAt(300));
		const inner = placesOn(['root', 'folder', 'inner'], folder, leftAt(500));
		expect(placesOn(['root', 'folder'], inner, leftAt(40)).places).toEqual([300, 500]);
		expect(placesOn(['root'], inner, leftAt(40)).places).toEqual([300]);
	});

	test('is the top of another list, whether it was changed in place or from a detail', () => {
		const inbox = placesOn(['inbox'], noPlaces, leftAt(0));
		expect(placesOn(['sent'], inbox, leftAt(800)).places).toEqual([undefined]);
		expect(placesOn(['sent'], placesOn(['inbox', 'mail'], inbox, leftAt(800)), leftAt(40)).places).toEqual([undefined]);
	});

	test('keeps the list place while the detail moves on to the next one', () => {
		const first = placesOn(['inbox', 'first'], placesOn(['inbox'], noPlaces, leftAt(0)), leftAt(800));
		expect(placesOn(['inbox', 'second'], first, leftAt(200)).places).toEqual([800, undefined]);
	});

	test('does not move when the same views are named again', () => {
		const list = placesOn(['list'], noPlaces, leftAt(0));
		expect(placesOn(['list'], list, leftAt(800))).toBe(list);
	});
});
