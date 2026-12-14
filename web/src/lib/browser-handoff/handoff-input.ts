import { clamp } from '$lib/clamp';

export type Modifiers = {
	alt: boolean;
	control: boolean;
	meta: boolean;
	shift: boolean;
};

export type MouseButton = 'left' | 'middle' | 'right' | 'none';

export type HandoffInput =
	| { type: 'mouse'; action: 'down' | 'up' | 'move'; x: number; y: number; button: MouseButton; clickCount: number; modifiers: Modifiers }
	| { type: 'wheel'; x: number; y: number; deltaX: number; deltaY: number }
	| { type: 'key'; action: 'down' | 'up'; key: string; code: string; keyCode: number; text: string; modifiers: Modifiers }
	| { type: 'text'; text: string }
	| { type: 'history'; direction: 'back' | 'forward' }
	| { type: 'reload' };

export type Viewport = { width: number; height: number };

export type FieldBox = { x: number; y: number; width: number; height: number };

export type ScreenFrame = Viewport & { image: string; fields: FieldBox[] };

export type Point = { x: number; y: number };

export type ScreenBox = { left: number; top: number; width: number; height: number };

export type ModifierKeys = { altKey: boolean; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean };

export type KeyPress = ModifierKeys & {
	key: string;
	code: string;
	keyCode: number;
	isComposing: boolean;
};

export type PressedPoint = Point & { at: number; clickCount: number };

const keysAnInputMethodOwns = new Set(['Process', 'Unidentified', 'Dead']);
const inputMethodKeyCode = 229;
const doubleClickMilliseconds = 500;
const doubleClickDistance = 6;

export function pointOnViewport(clientX: number, clientY: number, box: ScreenBox, viewport: Viewport): Point {
	const x = ((clientX - box.left) / box.width) * viewport.width;
	const y = ((clientY - box.top) / box.height) * viewport.height;
	return { x: clamp(Math.round(x), 0, viewport.width - 1), y: clamp(Math.round(y), 0, viewport.height - 1) };
}

export function mouseButtonOf(button: number): MouseButton {
	if (button === 0) return 'left';
	if (button === 1) return 'middle';
	if (button === 2) return 'right';
	return 'none';
}

export function modifiersOf(keys: ModifierKeys): Modifiers {
	return { alt: keys.altKey, control: keys.ctrlKey, meta: keys.metaKey, shift: keys.shiftKey };
}

export function nextPress(previous: PressedPoint | null, point: Point, at: number): PressedPoint {
	const isRepeated =
		previous !== null &&
		at - previous.at <= doubleClickMilliseconds &&
		Math.abs(point.x - previous.x) <= doubleClickDistance &&
		Math.abs(point.y - previous.y) <= doubleClickDistance;
	return { ...point, at, clickCount: isRepeated ? previous.clickCount + 1 : 1 };
}

export function keyInputOf(press: KeyPress, action: 'down' | 'up'): HandoffInput | null {
	if (isOwnedByTheInputMethod(press)) return null;
	if (isPasteShortcut(press)) return null;
	return {
		type: 'key',
		action,
		key: press.key,
		code: press.code,
		keyCode: press.keyCode,
		text: textTypedBy(press),
		modifiers: modifiersOf(press)
	};
}

const keysByEdit: Record<string, { key: string; code: string; keyCode: number; text: string }> = {
	deleteContentBackward: { key: 'Backspace', code: 'Backspace', keyCode: 8, text: '' },
	deleteContentForward: { key: 'Delete', code: 'Delete', keyCode: 46, text: '' },
	insertLineBreak: { key: 'Enter', code: 'Enter', keyCode: 13, text: '\r' },
	insertParagraph: { key: 'Enter', code: 'Enter', keyCode: 13, text: '\r' }
};

const noModifiers: Modifiers = { alt: false, control: false, meta: false, shift: false };

export function keyInputsOfEdit(inputType: string): HandoffInput[] {
	const pressed = keysByEdit[inputType];
	if (!pressed) return [];
	return [
		{ type: 'key', action: 'down', ...pressed, modifiers: noModifiers },
		{ type: 'key', action: 'up', ...pressed, modifiers: noModifiers }
	];
}

function isOwnedByTheInputMethod(press: KeyPress): boolean {
	return press.isComposing || press.keyCode === inputMethodKeyCode || keysAnInputMethodOwns.has(press.key);
}

function isPasteShortcut(press: KeyPress): boolean {
	return (press.ctrlKey || press.metaKey) && press.key.toLowerCase() === 'v';
}

function textTypedBy(press: KeyPress): string {
	if (press.key === 'Enter') return '\r';
	return [...press.key].length === 1 ? press.key : '';
}

export function withQueuedInput(queued: HandoffInput[], input: HandoffInput): HandoffInput[] {
	const last = queued.at(-1);
	if (isHover(last) && isHover(input)) return [...queued.slice(0, -1), input];
	if (last?.type === 'wheel' && input.type === 'wheel') {
		return [...queued.slice(0, -1), { ...input, deltaX: last.deltaX + input.deltaX, deltaY: last.deltaY + input.deltaY }];
	}
	return [...queued, input];
}

function isHover(input: HandoffInput | undefined): boolean {
	return input?.type === 'mouse' && input.action === 'move' && input.button === 'none';
}

export function isOnAField(point: Point, fields: FieldBox[]): boolean {
	return fields.some(
		(field) => point.x >= field.x && point.x < field.x + field.width && point.y >= field.y && point.y < field.y + field.height
	);
}

export type TouchGesture = 'tap' | 'scroll' | 'drag';

export type TouchTrack = { startX: number; startY: number; lastX: number; lastY: number; startedAt: number; gesture: TouchGesture };

export type TouchMove = { track: TouchTrack; scroll: { deltaX: number; deltaY: number } | null; startsDrag: boolean };

const tapDistance = 10;
const holdBeforeDragMilliseconds = 400;

export function beginTouch(clientX: number, clientY: number, at: number): TouchTrack {
	return { startX: clientX, startY: clientY, lastX: clientX, lastY: clientY, startedAt: at, gesture: 'tap' };
}

export function moveTouch(track: TouchTrack, clientX: number, clientY: number, at: number, viewportPerScreenPixel: number): TouchMove {
	if (track.gesture === 'tap' && Math.hypot(clientX - track.startX, clientY - track.startY) < tapDistance) {
		return { track, scroll: null, startsDrag: false };
	}
	const gesture = track.gesture === 'tap' ? gestureAfterHolding(at - track.startedAt) : track.gesture;
	const moved: TouchTrack = { ...track, lastX: clientX, lastY: clientY, gesture };
	if (gesture === 'drag') return { track: moved, scroll: null, startsDrag: track.gesture === 'tap' };
	return {
		track: moved,
		scroll: {
			deltaX: Math.round((track.lastX - clientX) * viewportPerScreenPixel),
			deltaY: Math.round((track.lastY - clientY) * viewportPerScreenPixel)
		},
		startsDrag: false
	};
}

function gestureAfterHolding(heldMilliseconds: number): TouchGesture {
	return heldMilliseconds >= holdBeforeDragMilliseconds ? 'drag' : 'scroll';
}

const pixelsPerWheelLine = 16;

export function wheelPixelsOf(delta: number, isInLines: boolean): number {
	return Math.round(isInLines ? delta * pixelsPerWheelLine : delta);
}

export function containedBox(area: ScreenBox, frame: Viewport): ScreenBox {
	const scale = Math.min(area.width / frame.width, area.height / frame.height);
	const width = frame.width * scale;
	const height = frame.height * scale;
	return { left: area.left + (area.width - width) / 2, top: area.top + (area.height - height) / 2, width, height };
}

export type Zoom = Point & { scale: number };

const largestZoom = 8;
const shareOfTheAreaAFieldTakes = 0.9;
const heightOfAFieldAboveTheKeyboard = 0.3;

export function zoomedBox(area: Viewport, frame: Viewport, zoom: Zoom | null): ScreenBox {
	const whole = containedBox({ left: 0, top: 0, ...area }, frame);
	if (!zoom) return whole;
	const width = whole.width * zoom.scale;
	const height = whole.height * zoom.scale;
	const pixelsPerPoint = width / frame.width;
	return {
		left: placedWithin(area.width, width, area.width / 2 - zoom.x * pixelsPerPoint),
		top: placedWithin(area.height, height, area.height / 2 - zoom.y * pixelsPerPoint),
		width,
		height
	};
}

function placedWithin(areaLength: number, length: number, wanted: number): number {
	return length <= areaLength ? (areaLength - length) / 2 : clamp(wanted, areaLength - length, 0);
}

function centreShownIn(area: Viewport, frame: Viewport, box: ScreenBox): Point {
	const pixelsPerPoint = box.width / frame.width;
	return { x: (area.width / 2 - box.left) / pixelsPerPoint, y: (area.height / 2 - box.top) / pixelsPerPoint };
}

export function zoomOntoField(area: Viewport, frame: ScreenFrame, point: Point): Zoom | null {
	const field = frame.fields.find((candidate) => isOnAField(point, [candidate]));
	const whole = containedBox({ left: 0, top: 0, ...area }, frame);
	if (!field || whole.width === 0) return null;
	const pixelsPerPoint = Math.min(1, (area.width * shareOfTheAreaAFieldTakes) / field.width);
	const scale = (pixelsPerPoint * frame.width) / whole.width;
	if (scale <= 1) return null;
	return {
		scale,
		x: field.x + field.width / 2,
		y: field.y + field.height / 2 + ((0.5 - heightOfAFieldAboveTheKeyboard) * area.height) / pixelsPerPoint
	};
}

export function pinchedZoom(area: Viewport, frame: Viewport, zoom: Zoom | null, focus: Point, ratio: number): Zoom | null {
	const box = zoomedBox(area, frame, zoom);
	const held = { x: ((focus.x - box.left) / box.width) * frame.width, y: ((focus.y - box.top) / box.height) * frame.height };
	const earlierScale = zoom?.scale ?? 1;
	const scale = Math.min(earlierScale * ratio, largestZoom);
	if (scale <= 1) return null;
	const pixelsPerPoint = (box.width / frame.width) * (scale / earlierScale);
	return { scale, x: held.x - (focus.x - area.width / 2) / pixelsPerPoint, y: held.y - (focus.y - area.height / 2) / pixelsPerPoint };
}

export type Panned = { zoom: Zoom | null; scroll: { deltaX: number; deltaY: number } | null };

export function pannedZoom(area: Viewport, frame: Viewport, zoom: Zoom | null, scroll: { deltaX: number; deltaY: number }): Panned {
	if (!zoom) return { zoom, scroll };
	const from = centreShownIn(area, frame, zoomedBox(area, frame, zoom));
	const to = centreShownIn(area, frame, zoomedBox(area, frame, { ...zoom, x: from.x + scroll.deltaX, y: from.y + scroll.deltaY }));
	const rest = { deltaX: Math.round(scroll.deltaX - (to.x - from.x)), deltaY: Math.round(scroll.deltaY - (to.y - from.y)) };
	return { zoom: { ...zoom, ...to }, scroll: rest.deltaX === 0 && rest.deltaY === 0 ? null : rest };
}

export function viewportOfArea(width: number, height: number): Viewport {
	return { width: Math.floor(width), height: Math.floor(height) };
}
