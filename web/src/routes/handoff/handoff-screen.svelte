<script lang="ts">
	import {
		beginTouch,
		isOnAField,
		keyInputOf,
		keyInputsOfEdit,
		modifiersOf,
		mouseButtonOf,
		moveTouch,
		nextPress,
		pannedZoom,
		pinchedZoom,
		pointOnViewport,
		viewportOfArea,
		wheelPixelsOf,
		zoomOntoField,
		zoomedBox,
		type HandoffInput,
		type MouseButton,
		type Point,
		type PressedPoint,
		type ScreenBox,
		type ScreenFrame,
		type TouchTrack,
		type Viewport,
		type Zoom
	} from '$lib/browser-handoff/handoff-input';
	import type { Snippet } from 'svelte';
	import type { Attachment } from 'svelte/attachments';

	type Props = {
		frame: ScreenFrame | null;
		label: string;
		waitingText: string;
		onInput: (input: HandoffInput) => void;
		onResize: (area: Viewport) => void;
		overlay?: Snippet<[ScreenBox, Viewport]>;
	};

	let { frame, label, waitingText, onInput, onResize, overlay }: Props = $props();

	let keyboard = $state<HTMLTextAreaElement>();
	let area = $state<Viewport>({ width: 0, height: 0 });
	let lastPress: PressedPoint | null = null;
	let pressedButton: MouseButton = 'none';
	let touch: TouchTrack | null = null;
	let zoom = $state<Zoom | null>(null);
	let fingers = new Map<number, Point>();

	const imageBox = $derived(frame ? zoomedBox(area, frame, zoom) : null);

	export function focusKeyboard(): void {
		keyboard?.focus();
	}

	function pointOf(event: MouseEvent, screen: HTMLElement): Point | null {
		return pointAt(event.clientX, event.clientY, screen);
	}

	function pointAt(clientX: number, clientY: number, screen: HTMLElement): Point | null {
		if (!frame || !imageBox) return null;
		const { left, top } = screen.getBoundingClientRect();
		return pointOnViewport(clientX - left, clientY - top, imageBox, frame);
	}

	function press(point: Point, button: MouseButton, at: number, modifiers: MouseEvent): void {
		lastPress = nextPress(lastPress, point, at);
		onInput({ type: 'mouse', action: 'down', ...point, button, clickCount: lastPress.clickCount, modifiers: modifiersOf(modifiers) });
	}

	function release(point: Point, button: MouseButton, modifiers: MouseEvent): void {
		onInput({ type: 'mouse', action: 'up', ...point, button, clickCount: lastPress?.clickCount ?? 1, modifiers: modifiersOf(modifiers) });
	}

	function onPointerDown(event: PointerEvent & { currentTarget: HTMLDivElement }): void {
		event.preventDefault();
		if (event.pointerType === 'touch') {
			fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
			touch = fingers.size === 1 ? beginTouch(event.clientX, event.clientY, event.timeStamp) : null;
			return;
		}
		focusKeyboard();
		const point = pointOf(event, event.currentTarget);
		if (!point) return;
		event.currentTarget.setPointerCapture(event.pointerId);
		pressedButton = mouseButtonOf(event.button);
		press(point, pressedButton, event.timeStamp, event);
	}

	function onPointerMove(event: PointerEvent & { currentTarget: HTMLDivElement }): void {
		const point = pointOf(event, event.currentTarget);
		if (!point || !frame) return;
		if (event.pointerType !== 'touch') {
			onInput({ type: 'mouse', action: 'move', ...point, button: pressedButton, clickCount: 0, modifiers: modifiersOf(event) });
			return;
		}
		if (fingers.size === 2) return pinch(event);
		if (!touch || !imageBox) return;
		const moved = moveTouch(touch, event.clientX, event.clientY, event.timeStamp, frame.width / imageBox.width);
		touch = moved.track;
		if (moved.scroll) scrollOrPan(point, moved.scroll);
		if (moved.startsDrag) startTouchDrag(moved.track, event);
		if (moved.track.gesture === 'drag') onInput({ type: 'mouse', action: 'move', ...point, button: 'left', clickCount: 0, modifiers: modifiersOf(event) });
	}

	function scrollOrPan(point: Point, scroll: { deltaX: number; deltaY: number }): void {
		if (!frame) return;
		const panned = pannedZoom(area, frame, zoom, scroll);
		zoom = panned.zoom;
		if (panned.scroll) onInput({ type: 'wheel', ...point, ...panned.scroll });
	}

	function pinch(event: PointerEvent & { currentTarget: HTMLDivElement }): void {
		const other = [...fingers].find(([pointerID]) => pointerID !== event.pointerId)?.[1];
		const earlier = fingers.get(event.pointerId);
		if (!frame || !other || !earlier) return;
		const spread = (finger: Point) => Math.hypot(finger.x - other.x, finger.y - other.y);
		const now = { x: event.clientX, y: event.clientY };
		const { left, top } = event.currentTarget.getBoundingClientRect();
		const focus = { x: (now.x + other.x) / 2 - left, y: (now.y + other.y) / 2 - top };
		if (spread(earlier) > 0) zoom = pinchedZoom(area, frame, zoom, focus, spread(now) / spread(earlier));
		fingers.set(event.pointerId, now);
	}

	function onPointerCancel(event: PointerEvent): void {
		fingers.delete(event.pointerId);
		touch = null;
	}

	function startTouchDrag(track: TouchTrack, event: PointerEvent & { currentTarget: HTMLDivElement }): void {
		const start = pointAt(track.startX, track.startY, event.currentTarget);
		if (start) press(start, 'left', event.timeStamp, event);
	}

	function onPointerUp(event: PointerEvent & { currentTarget: HTMLDivElement }): void {
		const point = pointOf(event, event.currentTarget);
		if (!point) return;
		if (event.pointerType !== 'touch') {
			release(point, mouseButtonOf(event.button), event);
			pressedButton = 'none';
			return;
		}
		fingers.delete(event.pointerId);
		const gesture = touch?.gesture;
		touch = null;
		if (gesture === 'drag') release(point, 'left', event);
		if (gesture !== 'tap') return;
		followTappedField(point);
		press(point, 'left', event.timeStamp, event);
		release(point, 'left', event);
	}

	function followTappedField(point: Point): void {
		if (!frame || !isOnAField(point, frame.fields)) {
			keyboard?.blur();
			return;
		}
		zoom = zoomOntoField(area, frame, point) ?? zoom;
		focusKeyboard();
	}

	function onEdit(event: InputEvent): void {
		const inputs = keyInputsOfEdit(event.inputType);
		if (inputs.length === 0) return;
		event.preventDefault();
		for (const input of inputs) onInput(input);
	}

	function onKey(event: KeyboardEvent, action: 'down' | 'up'): void {
		const input = keyInputOf(event, action);
		if (!input) return;
		event.preventDefault();
		onInput(input);
	}

	function sendTypedText(): void {
		if (!keyboard?.value) return;
		const text = keyboard.value;
		keyboard.value = '';
		onInput({ type: 'text', text });
	}

	function onTyped(event: Event): void {
		if (event instanceof InputEvent && event.isComposing) return;
		sendTypedText();
	}

	const followSize: Attachment<HTMLDivElement> = (screen) => {
		const observer = new ResizeObserver(([entry]) => {
			area = viewportOfArea(entry.contentRect.width, entry.contentRect.height);
			onResize(area);
		});
		observer.observe(screen);
		return () => observer.disconnect();
	};

	const takeWheel: Attachment<HTMLDivElement> = (screen) => {
		const onWheel = (event: WheelEvent) => {
			event.preventDefault();
			const point = pointOf(event, screen);
			if (!point) return;
			const isInLines = event.deltaMode === WheelEvent.DOM_DELTA_LINE;
			onInput({ type: 'wheel', ...point, deltaX: wheelPixelsOf(event.deltaX, isInLines), deltaY: wheelPixelsOf(event.deltaY, isInLines) });
		};
		screen.addEventListener('wheel', onWheel, { passive: false });
		return () => screen.removeEventListener('wheel', onWheel);
	};
</script>

<div
	role="application"
	aria-label={label}
	class="relative size-full touch-none overflow-hidden bg-muted select-none"
	{@attach followSize}
	{@attach takeWheel}
	onpointerdown={onPointerDown}
	onpointermove={onPointerMove}
	onpointerup={onPointerUp}
	onpointercancel={onPointerCancel}
	oncontextmenu={(event) => event.preventDefault()}
>
	{#if frame && imageBox}
		<img
			src={frame.image}
			alt=""
			draggable="false"
			class="pointer-events-none absolute max-w-none"
			style:left="{imageBox.left}px"
			style:top="{imageBox.top}px"
			style:width="{imageBox.width}px"
			style:height="{imageBox.height}px"
		/>
		{@render overlay?.(imageBox, frame)}
	{:else}
		<div role="status" aria-busy="true" class="flex size-full items-center justify-center text-sm text-muted-foreground">{waitingText}</div>
	{/if}
	<textarea
		bind:this={keyboard}
		aria-label={label}
		autocapitalize="off"
		autocomplete="off"
		spellcheck="false"
		class="pointer-events-none absolute top-0 left-0 size-px resize-none text-base opacity-0"
		onkeydown={(event) => onKey(event, 'down')}
		onkeyup={(event) => onKey(event, 'up')}
		onbeforeinput={onEdit}
		oninput={onTyped}
		oncompositionend={sendTypedText}
	></textarea>
</div>
