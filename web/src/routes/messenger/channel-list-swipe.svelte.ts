import {
	swipeSettleMilliseconds,
	swipeSettleTransition,
	type FollowFingerSwipeOptions
} from '$lib/components/follow-finger-swipe';
import { blurTypingElement } from '$lib/components/channel/keyboard-dismissal';

type ListSwipePlacement = { progress: number; isSettling: boolean };

export type ChannelListSwipeActions = {
	leave: () => void;
	disabled: boolean;
};

const listParallaxPercent = 30;

export class ChannelListSwipe {
	containerElement = $state<HTMLElement | null>(null);
	#placement = $state<ListSwipePlacement | undefined>(undefined);
	#settleTimer: ReturnType<typeof setTimeout> | undefined;

	readonly isRevealingList = $derived(this.#placement !== undefined);

	readonly foregroundStyle = $derived.by((): string | undefined => {
		const placement = this.#placement;
		if (!placement) return undefined;
		const transition = placement.isSettling ? swipeSettleTransition : 'none';
		return `transform: translateX(${placement.progress * 100}%); transition: ${transition}; box-shadow: -8px 0 24px rgb(0 0 0 / 0.12);`;
	});

	readonly listStyle = $derived.by((): string | undefined => {
		const placement = this.#placement;
		if (!placement) return undefined;
		const transition = placement.isSettling ? swipeSettleTransition : 'none';
		const offsetPercent = -(1 - placement.progress) * listParallaxPercent;
		return `transform: translateX(${offsetPercent}%); transition: ${transition};`;
	});

	swipeOptions(actions: ChannelListSwipeActions): FollowFingerSwipeOptions {
		const travelPixels = () => this.containerElement?.offsetWidth || window.innerWidth;
		return {
			disabled: actions.disabled,
			travelPixels,
			onStart: () => {
				clearTimeout(this.#settleTimer);
				blurTypingElement();
				this.#placement = { progress: 0, isSettling: false };
			},
			onMove: (progress) => {
				this.#placement = { progress, isSettling: false };
			},
			onEnd: (shouldLeave) => {
				this.#placement = { progress: shouldLeave ? 1 : 0, isSettling: true };
				this.#settleTimer = setTimeout(() => {
					if (shouldLeave) actions.leave();
					this.#placement = undefined;
				}, swipeSettleMilliseconds);
			}
		};
	}

	reset(): void {
		clearTimeout(this.#settleTimer);
		this.#placement = undefined;
	}

	destroy(): void {
		clearTimeout(this.#settleTimer);
	}
}
