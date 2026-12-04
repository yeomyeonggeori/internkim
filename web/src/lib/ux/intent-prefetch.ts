import type { Attachment } from 'svelte/attachments';

export type IntentPrefetchOptions = {
	/** Hover dwell time before firing prefetch, avoiding bursts when sweeping across rows. */
	delayMs?: number;
};

export type IntentPrefetcher<Key> = {
	schedule: (key: Key) => void;
	immediate: (key: Key) => void;
	cancel: () => void;
};

export function createIntentPrefetch<Key>(
	prefetch: (key: Key) => void,
	options: IntentPrefetchOptions = {}
): IntentPrefetcher<Key> {
	const delayMs = options.delayMs ?? 70;
	let timer: ReturnType<typeof setTimeout> | null = null;

	function cancel(): void {
		if (timer !== null) {
			clearTimeout(timer);
			timer = null;
		}
	}

	function schedule(key: Key): void {
		cancel();
		if (delayMs <= 0) {
			prefetch(key);
			return;
		}
		timer = setTimeout(() => {
			timer = null;
			prefetch(key);
		}, delayMs);
	}

	function immediate(key: Key): void {
		cancel();
		prefetch(key);
	}

	return { schedule, immediate, cancel };
}

/**
 * Svelte 5 attachment that fires a prefetch after a short pointer hover dwell
 * or immediately on focus/touchstart, cancelling cleanly if the pointer leaves.
 */
export function intentPrefetch(
	prefetch: () => void,
	options: IntentPrefetchOptions = {}
): Attachment<HTMLElement> {
	const controller = createIntentPrefetch<void>(() => prefetch(), options);
	return (element) => {
		const onEnter = () => controller.schedule();
		const onLeave = () => controller.cancel();
		const onImmediate = () => controller.immediate();

		element.addEventListener('pointerenter', onEnter);
		element.addEventListener('pointerleave', onLeave);
		element.addEventListener('focusin', onImmediate);
		element.addEventListener('touchstart', onImmediate, { passive: true });
		return () => {
			controller.cancel();
			element.removeEventListener('pointerenter', onEnter);
			element.removeEventListener('pointerleave', onLeave);
			element.removeEventListener('focusin', onImmediate);
			element.removeEventListener('touchstart', onImmediate);
		};
	};
}
