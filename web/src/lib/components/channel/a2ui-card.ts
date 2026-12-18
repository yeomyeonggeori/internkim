import { z } from 'zod';

const pathBinding = z.object({ '@path': z.string() });
const dynamicString = z.union([z.string(), z.number(), pathBinding]);
const dynamicValue = z.union([z.string(), z.number(), z.boolean(), pathBinding]);
const childList = z.union([z.array(z.string()), z.object({ path: z.string(), componentId: z.string() })]);
const justify = z.enum(['start', 'center', 'end', 'spaceBetween', 'spaceAround', 'spaceEvenly', 'stretch']).optional();
const align = z.enum(['start', 'center', 'end', 'stretch']).optional();
const weight = z.number().optional();

const componentSchema = z.discriminatedUnion('component', [
	z.object({ id: z.string(), component: z.literal('Text'), text: dynamicString, variant: z.enum(['caption', 'body']).optional(), weight }),
	z.object({ id: z.string(), component: z.literal('Card'), child: z.string(), weight }),
	z.object({ id: z.string(), component: z.literal('Column'), children: childList, justify, align, weight }),
	z.object({ id: z.string(), component: z.literal('Row'), children: childList, justify, align, weight }),
	z.object({ id: z.string(), component: z.literal('Divider'), axis: z.enum(['horizontal', 'vertical']).optional(), weight }),
	z.object({
		id: z.string(),
		component: z.literal('Button'),
		child: z.string(),
		variant: z.enum(['default', 'primary', 'borderless']).optional(),
		action: z.object({ event: z.object({ name: z.string().min(1), context: z.record(z.string(), dynamicValue).optional() }) }),
		weight
	}),
	z.object({
		id: z.string(),
		component: z.literal('TextField'),
		label: dynamicString,
		value: dynamicString.optional(),
		placeholder: dynamicString.optional(),
		variant: z.enum(['longText', 'number', 'shortText', 'obscured']).optional(),
		weight
	}),
	z.object({
		id: z.string(),
		component: z.literal('ChoicePicker'),
		label: dynamicString.optional(),
		variant: z.enum(['multipleSelection', 'mutuallyExclusive']).optional(),
		options: z.array(z.object({ label: dynamicString, value: z.string() })),
		value: z.union([z.array(z.string()), pathBinding]),
		displayStyle: z.enum(['checkbox', 'chips']).optional(),
		weight
	}),
	z.object({
		id: z.string(),
		component: z.literal('DateTimeInput'),
		value: dynamicString,
		enableDate: z.boolean().optional(),
		enableTime: z.boolean().optional(),
		label: dynamicString.optional(),
		weight
	})
]);

export const CARD_COMPONENT_NAMES = componentSchema.options.map((option) => option.shape.component.value);

const createSurfaceSchema = z.object({
	version: z.literal('1.0'),
	createSurface: z.object({
		surfaceId: z.string(),
		components: z.array(componentSchema),
		dataModel: z.record(z.string(), z.unknown()).optional()
	})
});

export type CardComponent = z.infer<typeof componentSchema>;
export type DynamicString = z.infer<typeof dynamicString>;
export type DynamicValue = z.infer<typeof dynamicValue>;
export type ChildList = z.infer<typeof childList>;
export type CardData = Record<string, unknown>;
export type CardSurface = { components: ReadonlyMap<string, CardComponent>; dataModel: CardData };
export type PlacedChild = { id: string; scope: string };
export type PressedButton = { key: string; label: string; values: Record<string, unknown> };

export const ROOT_COMPONENT_ID = 'root';

const drawnCards = new WeakMap<readonly unknown[], CardSurface | undefined>();

export function cardSurfaceOf(messages: readonly unknown[]): CardSurface | undefined {
	if (drawnCards.has(messages)) return drawnCards.get(messages);
	const surface = parsedSurfaceOf(messages);
	drawnCards.set(messages, surface);
	return surface;
}

function parsedSurfaceOf(messages: readonly unknown[]): CardSurface | undefined {
	const parsed = z.tuple([createSurfaceSchema]).safeParse(messages);
	if (!parsed.success) {
		console.warn('a card arrived in a shape this app cannot draw', { issues: parsed.error.issues });
		return undefined;
	}
	const { components, dataModel } = parsed.data[0].createSurface;
	const byID = new Map(components.map((component) => [component.id, component]));
	if (!byID.has(ROOT_COMPONENT_ID)) {
		console.warn('a card arrived without a root component to draw from');
		return undefined;
	}
	return { components: byID, dataModel: dataModel ?? {} };
}

export function absolutePath(scope: string, path: string): string {
	if (path.startsWith('/')) return path;
	return [scope, path].filter((part) => part !== '').join('/');
}

export function valueAt(data: CardData, pointer: string): unknown {
	return segmentsOf(pointer).reduce<unknown>((value, segment) => (isContainer(value) ? value[segment as keyof typeof value] : undefined), data);
}

export function withValueAt(data: CardData, pointer: string, value: unknown): CardData {
	const segments = segmentsOf(pointer);
	if (segments.length === 0) return data;
	return placed(data, segments, value) as CardData;
}

export function textOf(value: DynamicString | undefined, data: CardData, scope: string): string {
	if (value === undefined) return '';
	if (typeof value === 'object') return displayed(valueAt(data, absolutePath(scope, value['@path'])));
	return String(value);
}

export function boundPathOf(value: DynamicString | DynamicValue | readonly string[] | undefined, scope: string): string | undefined {
	if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
	return absolutePath(scope, (value as { '@path': string })['@path']);
}

export function selectedValuesOf(value: readonly string[] | { '@path': string }, data: CardData, scope: string): string[] {
	if (Array.isArray(value)) return [...value];
	const bound = valueAt(data, absolutePath(scope, (value as { '@path': string })['@path']));
	if (Array.isArray(bound)) return bound.filter((item): item is string => typeof item === 'string');
	return typeof bound === 'string' && bound !== '' ? [bound] : [];
}

export function childrenOf(children: ChildList, data: CardData, scope: string): PlacedChild[] {
	if (Array.isArray(children)) return children.map((id) => ({ id, scope }));
	const listPath = absolutePath(scope, children.path);
	const items = valueAt(data, listPath);
	if (!Array.isArray(items)) return [];
	return items.map((_, index) => ({ id: children.componentId, scope: `${listPath}/${index}` }));
}

export function pressedButtonOf(button: Extract<CardComponent, { component: 'Button' }>, surface: CardSurface, data: CardData, scope: string): PressedButton {
	const context = button.action.event.context ?? {};
	const values = Object.fromEntries(Object.entries(context).map(([name, value]) => [name, resolvedValue(value, data, scope)]));
	return { key: button.action.event.name, label: buttonLabelOf(button, surface, data, scope), values };
}

export function buttonLabelOf(button: Extract<CardComponent, { component: 'Button' }>, surface: CardSurface, data: CardData, scope: string): string {
	const child = surface.components.get(button.child);
	if (child?.component !== 'Text') return button.action.event.name;
	return textOf(child.text, data, scope) || button.action.event.name;
}

export type DateInputType = 'date' | 'time' | 'datetime-local';

export function dateInputTypeOf(input: Extract<CardComponent, { component: 'DateTimeInput' }>): DateInputType {
	if (input.enableTime && input.enableDate !== false) return input.enableDate ? 'datetime-local' : 'time';
	return 'date';
}

export function dateInputValueOf(value: string, type: DateInputType): string {
	if (type === 'date') return value.slice(0, 10);
	if (type === 'datetime-local') return value.slice(0, 16);
	return value;
}

export function pickedValues(selected: readonly string[], value: string, isPicked: boolean, isSingle: boolean): string[] {
	if (!isPicked) return selected.filter((picked) => picked !== value);
	if (isSingle) return [value];
	return selected.includes(value) ? [...selected] : [...selected, value];
}

function resolvedValue(value: DynamicValue, data: CardData, scope: string): unknown {
	if (typeof value === 'object') return valueAt(data, absolutePath(scope, value['@path'])) ?? null;
	return value;
}

function displayed(value: unknown): string {
	if (value === undefined || value === null) return '';
	if (typeof value === 'object') return JSON.stringify(value);
	return String(value);
}

function segmentsOf(pointer: string): string[] {
	return pointer
		.split('/')
		.filter((segment) => segment !== '')
		.map((segment) => segment.replaceAll('~1', '/').replaceAll('~0', '~'));
}

function isContainer(value: unknown): value is Record<string, unknown> | unknown[] {
	return typeof value === 'object' && value !== null;
}

function placed(container: unknown, segments: string[], value: unknown): unknown {
	const [segment, ...rest] = segments;
	const current = isContainer(container) ? container : {};
	const next = rest.length === 0 ? value : placed((current as Record<string, unknown>)[segment], rest, value);
	if (Array.isArray(current)) return current.map((item, index) => (String(index) === segment ? next : item));
	return { ...current, [segment]: next };
}
