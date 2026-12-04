export type DelayedVisibleOptions = {
	delayMs?: number;
	minVisibleMs?: number;
};

export type DelayedVisible = {
	readonly visible: boolean;
};

/**
 * Delays showing a pending UI (skeleton or progress bar) until work has lasted
 * at least `delayMs`, and once shown keeps it visible for `minVisibleMs` so fast
 * transitions never flash or flicker.
 */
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

	function clearTimers(): void {
		if (showTimer !== null) {
			clearTimeout(showTimer);
			showTimer = null;
		}
		if (hideTimer !== null) {
			clearTimeout(hideTimer);
			hideTimer = null;
		}
	}

	$effect(() => {
		const active = isActive();
		if (active) {
			if (hideTimer !== null) {
				clearTimeout(hideTimer);
				hideTimer = null;
			}
			if (visible || showTimer !== null) return;
			if (delayMs <= 0) {
				shownAt = performance.now();
				visible = true;
				return;
			}
			showTimer = setTimeout(() => {
				showTimer = null;
				shownAt = performance.now();
				visible = true;
			}, delayMs);
		} else {
			if (showTimer !== null) {
				clearTimeout(showTimer);
				showTimer = null;
			}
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
	});

	$effect(() => () => clearTimers());

	return {
		get visible() {
			return visible;
		}
	};
}
