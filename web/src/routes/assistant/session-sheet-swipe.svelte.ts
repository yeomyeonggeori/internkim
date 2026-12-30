import {
	swipeSettleFade,
	swipeSettleMilliseconds,
	swipeSettleTransition,
	type FollowFingerSwipeOptions
} from '$lib/components/follow-finger-swipe';

type SheetPlacement = { hiddenFraction: number; isSettling: boolean };

export type SessionSheetSwipeActions = {
	open: () => void;
	close: () => void;
	disabled: boolean;
};

export class SessionSheetSwipe {
	sheetElement = $state<HTMLElement | null>(null);
	#placement = $state<SheetPlacement | undefined>(undefined);
	#settleTimer: ReturnType<typeof setTimeout> | undefined;

	readonly sheetStyle = $derived.by((): string | undefined => {
		const placement = this.#placement;
		if (!placement) return undefined;
		const transition = placement.isSettling ? swipeSettleTransition : 'none';
		return `transform: translateX(${-placement.hiddenFraction * 100}%); transition: ${transition}; animation-duration: 0s;`;
	});

	readonly overlayStyle = $derived.by((): string | undefined => {
		const placement = this.#placement;
		if (!placement) return undefined;
		const transition = placement.isSettling ? swipeSettleFade : 'none';
		return `opacity: ${1 - placement.hiddenFraction}; transition: ${transition}; animation-duration: 0s;`;
	});

	swipeOptions(actions: SessionSheetSwipeActions): FollowFingerSwipeOptions {
		return {
			disabled: actions.disabled,
			travelPixels: () => this.sheetElement?.offsetWidth || window.innerWidth,
			onStart: () => {
				clearTimeout(this.#settleTimer);
				this.#placement = { hiddenFraction: 1, isSettling: false };
				actions.open();
			},
			onMove: (progress) => {
				this.#placement = { hiddenFraction: 1 - progress, isSettling: false };
			},
			onEnd: (shouldOpen) => {
				this.#placement = {
					hiddenFraction: shouldOpen ? 0 : 1,
					isSettling: true
				};
				this.#settleTimer = setTimeout(() => {
					if (shouldOpen) {
						this.#placement = undefined;
						return;
					}
					actions.close();
					this.#settleTimer = setTimeout(() => (this.#placement = undefined), swipeSettleMilliseconds);
				}, swipeSettleMilliseconds);
			}
		};
	}

	destroy(): void {
		clearTimeout(this.#settleTimer);
	}
}
