import type { Action } from 'svelte/action';

type LightboxPanOptions = {
	isEnabled: () => boolean;
	scale: () => number;
};

type Point = { x: number; y: number };
type Size = { width: number; height: number };
type Grip = { pointer: Point; offset: Point };

const pictureSelector = '[data-lightbox-picture]';
const nowhere: Point = { x: 0, y: 0 };
const unmeasured: Size = { width: 0, height: 0 };

function within(value: number, pictureLength: number, viewportLength: number, restingShift: number): number {
	const overhang = (pictureLength - viewportLength) / 2;
	if (overhang <= 0) return 0;
	const lowest = Math.min(0, -overhang - restingShift);
	const highest = Math.max(0, overhang - restingShift);
	return Math.min(highest, Math.max(lowest, value));
}

function pixels(length: string): number {
	return Number.parseFloat(length) || 0;
}

function isOnPicture(target: EventTarget | null): boolean {
	return target instanceof Element && target.closest(pictureSelector) !== null;
}

export class LightboxPan {
	isPanning = $state(false);
	#wanted = $state<Point>(nowhere);
	#picture = $state<Size>(unmeasured);
	#viewport = $state<Size>(unmeasured);
	#restingShift = $state<Point>(nowhere);
	#grip: Grip | null = null;
	offset = $derived.by<Point>(() => {
		const scale = this.options.scale();
		return {
			x: within(this.#wanted.x, this.#picture.width * scale, this.#viewport.width, this.#restingShift.x),
			y: within(this.#wanted.y, this.#picture.height * scale, this.#viewport.height, this.#restingShift.y)
		};
	});

	constructor(private readonly options: LightboxPanOptions) {}

	reset(): void {
		this.#wanted = nowhere;
		this.#grip = null;
		this.isPanning = false;
	}

	start(pointer: Point, viewer: HTMLElement): boolean {
		if (!this.options.isEnabled()) return false;
		this.#measure(viewer);
		this.#grip = { pointer, offset: this.offset };
		this.isPanning = true;
		return true;
	}

	move(pointer: Point): void {
		if (!this.#grip) return;
		this.#wanted = {
			x: this.#grip.offset.x + pointer.x - this.#grip.pointer.x,
			y: this.#grip.offset.y + pointer.y - this.#grip.pointer.y
		};
	}

	end(): void {
		if (!this.#grip) return;
		this.#wanted = this.offset;
		this.#grip = null;
		this.isPanning = false;
	}

	scroll(delta: Point, viewer: HTMLElement): boolean {
		if (!this.options.isEnabled()) return false;
		this.#measure(viewer);
		const from = this.offset;
		this.#wanted = { x: from.x - delta.x, y: from.y - delta.y };
		this.#wanted = this.offset;
		return true;
	}

	#measure(viewer: HTMLElement): void {
		const picture = viewer.querySelector(pictureSelector);
		if (!(picture instanceof HTMLElement)) return;
		this.#picture = { width: picture.offsetWidth, height: picture.offsetHeight };
		this.#viewport = { width: viewer.clientWidth, height: viewer.clientHeight };
		const padding = getComputedStyle(viewer);
		this.#restingShift = {
			x: (pixels(padding.paddingLeft) - pixels(padding.paddingRight)) / 2,
			y: (pixels(padding.paddingTop) - pixels(padding.paddingBottom)) / 2
		};
	}
}

export const pansWhenZoomed: Action<HTMLElement, LightboxPan> = (node, pan) => {
	function pointerDown(event: PointerEvent): void {
		if (event.pointerType !== 'mouse' || event.button !== 0 || !isOnPicture(event.target)) return;
		if (!pan.start({ x: event.clientX, y: event.clientY }, node)) return;
		event.preventDefault();
		node.setPointerCapture(event.pointerId);
	}

	function pointerMove(event: PointerEvent): void {
		if (event.pointerType === 'mouse') pan.move({ x: event.clientX, y: event.clientY });
	}

	function pointerUp(event: PointerEvent): void {
		if (event.pointerType === 'mouse') pan.end();
	}

	function touchStart(event: TouchEvent): void {
		const touch = event.touches[0];
		if (event.touches.length !== 1 || !touch || !isOnPicture(event.target)) {
			pan.end();
			return;
		}
		pan.start({ x: touch.clientX, y: touch.clientY }, node);
	}

	function touchMove(event: TouchEvent): void {
		const touch = event.touches[0];
		if (!pan.isPanning || !touch) return;
		if (event.touches.length !== 1) {
			pan.end();
			return;
		}
		event.preventDefault();
		pan.move({ x: touch.clientX, y: touch.clientY });
	}

	function touchEnd(): void {
		pan.end();
	}

	function wheel(event: WheelEvent): void {
		if (event.ctrlKey) return;
		if (pan.scroll({ x: event.deltaX, y: event.deltaY }, node)) event.preventDefault();
	}

	function dragStart(event: DragEvent): void {
		if (pan.isPanning) event.preventDefault();
	}

	node.addEventListener('pointerdown', pointerDown);
	node.addEventListener('pointermove', pointerMove);
	node.addEventListener('pointerup', pointerUp);
	node.addEventListener('pointercancel', pointerUp);
	node.addEventListener('touchstart', touchStart, { passive: true });
	node.addEventListener('touchmove', touchMove, { passive: false });
	node.addEventListener('touchend', touchEnd);
	node.addEventListener('touchcancel', touchEnd);
	node.addEventListener('wheel', wheel, { passive: false });
	node.addEventListener('dragstart', dragStart);
	return {
		destroy() {
			node.removeEventListener('pointerdown', pointerDown);
			node.removeEventListener('pointermove', pointerMove);
			node.removeEventListener('pointerup', pointerUp);
			node.removeEventListener('pointercancel', pointerUp);
			node.removeEventListener('touchstart', touchStart);
			node.removeEventListener('touchmove', touchMove);
			node.removeEventListener('touchend', touchEnd);
			node.removeEventListener('touchcancel', touchEnd);
			node.removeEventListener('wheel', wheel);
			node.removeEventListener('dragstart', dragStart);
		}
	};
};
