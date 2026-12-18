import { describe, expect, test } from 'bun:test';
import {
	cardSurfaceOf,
	childrenOf,
	pressedButtonOf,
	selectedValuesOf,
	textOf,
	valueAt,
	withValueAt,
	type CardComponent,
	type CardSurface
} from '../../../src/lib/components/channel/a2ui-card';

const leaveRequest = [
	{
		version: '1.0',
		createSurface: {
			surfaceId: 'main',
			catalogId: 'https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json',
			components: [
				{ id: 'root', component: 'Card', child: 'body' },
				{ id: 'body', component: 'Column', children: ['title', 'kind', 'reason', 'submit'] },
				{ id: 'title', component: 'Text', text: '휴가 신청' },
				{
					id: 'kind',
					component: 'ChoicePicker',
					label: '종류',
					variant: 'mutuallyExclusive',
					options: [
						{ label: '연차', value: 'annual' },
						{ label: '반차', value: 'half' }
					],
					value: { '@path': '/kind' },
					displayStyle: 'chips'
				},
				{ id: 'reason', component: 'TextField', label: '사유', value: { '@path': '/reason' }, variant: 'longText' },
				{
					id: 'submit',
					component: 'Button',
					child: 'submitLabel',
					variant: 'primary',
					action: { event: { name: 'submit_leave', context: { kind: { '@path': '/kind' }, reason: { '@path': '/reason' } } } }
				},
				{ id: 'submitLabel', component: 'Text', text: '올리기' }
			],
			dataModel: { kind: ['annual'] }
		}
	}
];

function drawn(messages: unknown[]): CardSurface {
	const surface = cardSurfaceOf(messages);
	if (!surface) throw new Error('expected the card to be drawable');
	return surface;
}

function buttonOf(surface: CardSurface, id: string): Extract<CardComponent, { component: 'Button' }> {
	const component = surface.components.get(id);
	if (component?.component !== 'Button') throw new Error(`${id} is not a button`);
	return component;
}

describe('a card the agent sent', () => {
	test('is drawn from its one surface, starting at root', () => {
		const surface = drawn(leaveRequest);
		expect(surface.components.get('root')?.component).toBe('Card');
		expect(surface.dataModel).toEqual({ kind: ['annual'] });
	});

	test('is not drawn when it uses a component this app does not have', () => {
		const withImage = structuredClone(leaveRequest);
		withImage[0].createSurface.components.push({ id: 'photo', component: 'Image', url: 'https://example.com/a.png' } as never);
		expect(cardSurfaceOf(withImage)).toBeUndefined();
	});

	test('is not drawn without a root', () => {
		const withoutRoot = structuredClone(leaveRequest);
		withoutRoot[0].createSurface.components = withoutRoot[0].createSurface.components.filter((component) => component.id !== 'root');
		expect(cardSurfaceOf(withoutRoot)).toBeUndefined();
	});

	test('sends what the person typed and picked with the button they pressed', () => {
		const surface = drawn(leaveRequest);
		const typed = withValueAt(withValueAt(surface.dataModel, '/kind', ['half']), '/reason', '병원 진료');
		expect(pressedButtonOf(buttonOf(surface, 'submit'), surface, typed, '')).toEqual({
			key: 'submit_leave',
			label: '올리기',
			values: { kind: ['half'], reason: '병원 진료' }
		});
	});

	test('sends null for an input nobody filled in', () => {
		const surface = drawn(leaveRequest);
		expect(pressedButtonOf(buttonOf(surface, 'submit'), surface, surface.dataModel, '').values.reason).toBeNull();
	});
});

describe('the data a card holds', () => {
	test('is read and written by JSON pointer without changing the original', () => {
		const before = { leave: { days: [1, 2] } };
		const after = withValueAt(before, '/leave/days/1', 3);
		expect(valueAt(after, '/leave/days/1')).toBe(3);
		expect(valueAt(before, '/leave/days/1')).toBe(2);
	});

	test('fills text from a bound path, relative inside a list item', () => {
		const data = { people: [{ name: '이샘플' }, { name: '박예시' }] };
		expect(textOf({ '@path': 'name' }, data, '/people/1')).toBe('박예시');
		expect(textOf({ '@path': '/people/0/name' }, data, '')).toBe('이샘플');
	});

	test('repeats a template once per list item', () => {
		const data = { people: [{ name: '이샘플' }, { name: '박예시' }] };
		expect(childrenOf({ path: '/people', componentId: 'person' }, data, '')).toEqual([
			{ id: 'person', scope: '/people/0' },
			{ id: 'person', scope: '/people/1' }
		]);
	});

	test('reads a single picked value bound as text the same as a list', () => {
		expect(selectedValuesOf({ '@path': '/kind' }, { kind: 'annual' }, '')).toEqual(['annual']);
		expect(selectedValuesOf({ '@path': '/kind' }, {}, '')).toEqual([]);
	});
});
