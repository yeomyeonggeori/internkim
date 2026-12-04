import {
	swipeSettleMilliseconds,
	swipeSettleTransition,
	type FollowFingerSwipeOptions
} from '$lib/components/follow-finger-swipe';

type ThreadPlacement = { progress: number; travelPixels: number; isSettling: boolean };

export type ThreadSwipeBackActions = {
	leave: () => void;
	disabled: boolean;
};

const conversationParallaxPercent = 30;

export class ThreadSwipeBack {
	threadElement = $state<HTMLElement | null>(null);
	#placement = $state<ThreadPlacement | undefined>(undefined);
	#settleTimer: ReturnType<typeof setTimeout> | undefined;

	readonly isRevealingConversation = $derived(this.#placement !== undefined);

	readonly threadStyle = $derived.by((): string | undefined => {
		const placement = this.#placement;
		if (!placement) return undefined;
		return `transform: translateX(${placement.progress * 100}%); transition: ${this.#transitionOf(placement)}; box-shadow: -8px 0 24px rgb(0 0 0 / 0.12);`;
	});

	readonly conversationStyle = $derived.by((): string | undefined => {
		const placement = this.#placement;
		if (!placement) return undefined;
		const offsetPercent = -(1 - placement.progress) * conversationParallaxPercent;
		return `transform: translateX(${offsetPercent}%); transition: ${this.#transitionOf(placement)};`;
	});

	readonly crumbsStyle = $derived.by((): string | undefined => {
		const placement = this.#placement;
		if (!placement) return undefined;
		return `transform: translateX(${placement.progress * placement.travelPixels}px); transition: ${this.#transitionOf(placement)};`;
	});

	swipeOptions(actions: ThreadSwipeBackActions): FollowFingerSwipeOptions {
		const travelPixels = () => this.threadElement?.offsetWidth || window.innerWidth;
		return {
			disabled: actions.disabled,
			travelPixels,
			onStart: () => {
				clearTimeout(this.#settleTimer);
				this.#placement = { progress: 0, travelPixels: travelPixels(), isSettling: false };
			},
			onMove: (progress) => {
				this.#placement = { progress, travelPixels: travelPixels(), isSettling: false };
			},
			onEnd: (shouldLeave) => {
				this.#placement = { progress: shouldLeave ? 1 : 0, travelPixels: travelPixels(), isSettling: true };
				this.#settleTimer = setTimeout(() => {
					if (shouldLeave) actions.leave();
					else this.#placement = undefined;
				}, swipeSettleMilliseconds);
			}
		};
	}

	reset(): void {
		clearTimeout(this.#settleTimer);
		this.#placement = undefined;
	}

	#transitionOf(placement: ThreadPlacement): string {
		return placement.isSettling ? swipeSettleTransition : 'none';
	}
}
