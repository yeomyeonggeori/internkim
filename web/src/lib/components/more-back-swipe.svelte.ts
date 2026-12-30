import {
	swipeSettleMilliseconds,
	swipeSettleTransition,
	type FollowFingerSwipeOptions
} from '$lib/components/follow-finger-swipe';
import { moreItemAbove, moreSectionOf, type MoreSwipeTarget } from './more-navigation';

type SwipePlacement = { progress: number; isSettling: boolean };

export type MoreBackSwipeActions = {
	openMore: (href: string) => void;
	runInPageBack: () => void;
	goPreviousPage: (fallbackHref: string) => void;
};

class MoreBackSwipeRegistry {
	isHandlingSwipe = $state(false);
}

export const moreBackSwipeRegistry = new MoreBackSwipeRegistry();

export class MoreBackSwipe {
	containerElement = $state<HTMLElement | null>(null);
	#placement = $state<SwipePlacement | undefined>(undefined);
	#settleTimer: ReturnType<typeof setTimeout> | undefined;
	#sectionHistoryDepth = 0;

	readonly isSwiping = $derived(this.#placement !== undefined);

	readonly contentStyle = $derived.by((): string | undefined => {
		const placement = this.#placement;
		if (!placement) return undefined;
		const transition = placement.isSettling ? swipeSettleTransition : 'none';
		return `transform: translateX(${placement.progress * 100}%); transition: ${transition};`;
	});

	get hasSectionHistory(): boolean {
		return this.#sectionHistoryDepth > 0;
	}

	recordNavigation(
		fromPathname: string | undefined,
		toPathname: string | undefined,
		navigationType: string | undefined,
		moreItemHrefs: string[]
	): void {
		this.reset();
		if (!toPathname) {
			this.#sectionHistoryDepth = 0;
			return;
		}
		const toSection = moreSectionOf(toPathname, moreItemHrefs);
		const isAtSectionRoot = toSection !== undefined && moreItemAbove(toPathname, moreItemHrefs) === undefined;
		if (!toSection || isAtSectionRoot) {
			this.#sectionHistoryDepth = 0;
			return;
		}
		if (navigationType === 'popstate') {
			this.#sectionHistoryDepth = Math.max(0, this.#sectionHistoryDepth - 1);
			return;
		}
		const fromSection = fromPathname ? moreSectionOf(fromPathname, moreItemHrefs) : undefined;
		if (fromSection === toSection) {
			this.#sectionHistoryDepth += 1;
		} else {
			this.#sectionHistoryDepth = 0;
		}
	}

	swipeOptions(target: MoreSwipeTarget, actions: MoreBackSwipeActions): FollowFingerSwipeOptions {
		const travelPixels = () => this.containerElement?.offsetWidth || window.innerWidth;
		return {
			disabled: target.kind === 'none',
			travelPixels,
			onStart: () => {
				clearTimeout(this.#settleTimer);
				this.#placement = { progress: 0, isSettling: false };
			},
			onMove: (progress) => {
				this.#placement = { progress, isSettling: false };
			},
			onEnd: (shouldCommit) => {
				this.#placement = { progress: shouldCommit ? 1 : 0, isSettling: true };
				this.#settleTimer = setTimeout(() => {
					if (shouldCommit) {
						if (target.kind === 'in-page-back') actions.runInPageBack();
						else if (target.kind === 'previous-page') actions.goPreviousPage(target.fallbackHref);
						else if (target.kind === 'more') actions.openMore(target.href);
					}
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
