import type { FieldBox } from './handoff-input';

export type ShownStep = { command: string; box: FieldBox | null; isDone: boolean };

export type ScreenEvent =
	| { kind: 'frame'; image: string; width: number; height: number; url: string }
	| { kind: 'step'; step: ShownStep }
	| { kind: 'closed' };

const frameEventKind = 'browser.screen.frame';
const stepEventKind = 'browser.screen.step';
const closedEventKind = 'browser.screen.closed';

export function screenEventOf(offered: unknown): ScreenEvent | null {
	const held = recordOf(offered);
	if (held.kind === closedEventKind) return { kind: 'closed' };
	if (held.kind === stepEventKind) return stepOf(held);
	return held.kind === frameEventKind ? frameOf(held) : null;
}

function frameOf(held: Record<string, unknown>): ScreenEvent | null {
	const { image, width, height, url } = held;
	if (typeof image !== 'string' || image === '' || !isLength(width) || !isLength(height)) return null;
	return { kind: 'frame', image, width, height, url: typeof url === 'string' ? url : '' };
}

function stepOf(held: Record<string, unknown>): ScreenEvent | null {
	if (typeof held.command !== 'string' || held.command === '') return null;
	return { kind: 'step', step: { command: held.command, box: boxOf(held.box), isDone: held.isDone === true } };
}

function boxOf(offered: unknown): FieldBox | null {
	const { x, y, width, height } = recordOf(offered);
	return typeof x === 'number' && typeof y === 'number' && isLength(width) && isLength(height) ? { x, y, width, height } : null;
}

function isLength(offered: unknown): offered is number {
	return typeof offered === 'number' && Number.isFinite(offered) && offered > 0;
}

function recordOf(offered: unknown): Record<string, unknown> {
	return typeof offered === 'object' && offered !== null ? { ...offered } : {};
}
