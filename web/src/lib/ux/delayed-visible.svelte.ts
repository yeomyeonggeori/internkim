export type DelayedVisibleOptions = {
	delayMs?: number;
	minVisibleMs?: number;
};

export type DelayedVisible = {
	readonly visible: boolean;
};

export function createDelayedVisible(
	isActive: () => boolean,
	options: DelayedVisibleOptions = {}
): DelayedVisible {
	const delayMs = options.delayMs ?? 150;
	const minVisibleMs = options.minVisibleMs ?? 200;

	let visible = $state(false);
	let shownAt = 0;
	let showTimer: ReturnType<typeof setTimeout> | null = null;
	let hideTimer: ReturnType<typeof setTimeout> | null = null;

	function cancelShow(): void {
		if (showTimer === null) return;
		clearTimeout(showTimer);
		showTimer = null;
	}

	function cancelHide(): void {
		if (hideTimer === null) return;
		clearTimeout(hideTimer);
		hideTimer = null;
	}

	function reveal(): void {
		shownAt = performance.now();
		visible = true;
	}

	function scheduleShow(): void {
		cancelHide();
		if (visible || showTimer !== null) return;
		if (delayMs <= 0) {
			reveal();
			return;
		}
		showTimer = setTimeout(() => {
			showTimer = null;
			reveal();
		}, delayMs);
	}

	function scheduleHide(): void {
		cancelShow();
		if (!visible || hideTimer !== null) return;
		const remaining = Math.max(0, minVisibleMs - (performance.now() - shownAt));
		if (remaining === 0) {
			visible = false;
			return;
		}
		hideTimer = setTimeout(() => {
			hideTimer = null;
			visible = false;
		}, remaining);
	}

	$effect(() => {
		if (isActive()) scheduleShow();
		else scheduleHide();
	});

	$effect(() => () => {
		cancelShow();
		cancelHide();
	});

	return {
		get visible() {
			return visible;
		}
	};
}
