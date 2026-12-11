import { describe, expect, test } from 'bun:test';
import {
	colourOf,
	labelRenamedTo,
	labelsRenamed,
	taskDefinitionsOf,
	taskVocabularyOfDefinitions,
	vocabularyOf
} from '../../../src/lib/task/task-vocabulary';

describe('colourOf', () => {
	test('keeps the colour someone chose', () => {
		expect(colourOf({ name: '오샘플', color: '#2563eb' })).toBe('#2563eb');
	});

	test('gives the same name the same colour every time', () => {
		expect(colourOf({ name: '오샘플' })).toBe(colourOf({ name: '오샘플' }));
	});

	test('gives different names different colours', () => {
		expect(colourOf({ name: '오샘플' })).not.toBe(colourOf({ name: '태스크포스' }));
	});
});

describe('taskDefinitionsOf', () => {
	test('turns the stored vocabulary into what the board reads', () => {
		const definitions = taskDefinitionsOf({
			businesses: [{ name: '오샘플', color: '#111111' }],
			types: [{ name: '개발' }]
		});
		expect(definitions.categories).toEqual(['오샘플']);
		expect(definitions.categoryColors?.['오샘플']).toBe('#111111');
		expect(definitions.types).toEqual(['개발']);
		expect(definitions.sizes.map((size) => size.name)).toEqual(['XS', 'S', 'M', 'L', 'XL', 'XXL']);
	});

	test('leaves a value nobody coloured out of the stored colours', () => {
		const definitions = taskDefinitionsOf({ types: [{ name: '개발' }, { name: '운영', color: '#222222' }] });
		expect(definitions.typeColors?.['개발']).toBe(undefined);
		expect(definitions.typeColors?.['운영']).toBe('#222222');
	});

	test('sizes are the same for a company that has chosen nothing', () => {
		const definitions = taskDefinitionsOf(vocabularyOf({}));
		expect(definitions.categories).toEqual([]);
		expect(definitions.sizes.map((size) => size.name)).toEqual(['XS', 'S', 'M', 'L', 'XL', 'XXL']);
	});
});

describe('vocabularyOf', () => {
	test('ignores entries that are not named', () => {
		const vocabulary = vocabularyOf({ businesses: [{ name: '오샘플' }, { color: '#fff' }, 'nope'] });
		expect(vocabulary.businesses).toEqual([{ name: '오샘플' }]);
	});

	test('survives a column that holds nothing useful', () => {
		expect(vocabularyOf(null)).toEqual({});
		expect(vocabularyOf('{}')).toEqual({});
	});
});

describe('taskVocabularyOfDefinitions', () => {
	test('turns editor definitions back into the stored vocabulary', () => {
		const vocabulary = taskVocabularyOfDefinitions({
			categories: ['오샘플', '태스크포스'],
			categoryColors: { 오샘플: '#111111' },
			types: ['개발'],
			typeColors: {}
		});
		expect(vocabulary.businesses).toEqual([{ name: '오샘플', color: '#111111' }, { name: '태스크포스' }]);
		expect(vocabulary.types).toEqual([{ name: '개발' }]);
	});

	test('carries what each label holds through the editor and back', () => {
		const stored = {
			businesses: [{ name: '오샘플', color: '#111111', description: '자사 폰트 브랜드의 일' }, { name: '태스크포스' }],
			types: [{ name: '개발', description: '코드를 작성하거나 고치는 일' }]
		};
		const definitions = taskDefinitionsOf(stored);
		expect(definitions.categoryDescriptions).toEqual({ 오샘플: '자사 폰트 브랜드의 일' });
		expect(taskVocabularyOfDefinitions(definitions)).toEqual(stored);
	});

	test('stores no description for a label whose description was cleared', () => {
		const vocabulary = taskVocabularyOfDefinitions({
			categories: ['오샘플'],
			categoryDescriptions: { 오샘플: '  ' },
			types: []
		});
		expect(vocabulary.businesses).toEqual([{ name: '오샘플' }]);
	});

	test('round-trips through the definitions the board reads', () => {
		const stored = {
			businesses: [{ name: '오샘플', color: '#111111' }, { name: '태스크포스' }],
			types: [{ name: '개발' }, { name: '운영', color: '#222222' }]
		};
		expect(taskVocabularyOfDefinitions(taskDefinitionsOf(stored))).toEqual(stored);
	});
});

describe('renaming a label', () => {
	test('says which label a renamed one was', () => {
		const written = labelsRenamed([{ name: 'AINTER', color: '#db3333' }, { name: '오샘플' }], { AINTER: '견본 디자인' });
		expect(written).toEqual([{ name: 'AINTER', color: '#db3333', renamedFrom: '견본 디자인' }, { name: '오샘플' }]);
	});

	test('keeps the first name through a second rename before the save', () => {
		const once = labelRenamedTo({}, '견본 디자인', 'AINTER');
		expect(labelRenamedTo(once, 'AINTER', 'AINTER 스튜디오')).toEqual({ 'AINTER 스튜디오': '견본 디자인' });
	});

	test('forgets a rename taken back to the original name', () => {
		const once = labelRenamedTo({}, '견본 디자인', 'AINTER');
		expect(labelRenamedTo(once, 'AINTER', '견본 디자인')).toEqual({});
	});
});
