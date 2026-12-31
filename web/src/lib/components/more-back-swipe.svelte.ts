import {
	swipeForegroundShadow,
	swipeSettleMilliseconds,
	swipeSettleTransition,
	underlayOffsetPercent,
	type FollowFingerSwipeOptions
} from '$lib/components/follow-finger-swipe';
import { moreItemAbove, moreSectionOf, type MoreBackTarget } from './more-navigation';
import type { PagePicture } from './page-picture';

type SwipePlacement = { progress: number; isSettling: boolean };

type LeftPage = { picture: PagePicture | undefined };

class MoreBackSwipeRegistry {
	isHandlingSwipe = $state(false);
}

export const moreBackSwipeRegistry = new MoreBackSwipeRegistry();

export class MoreBackSwipe {
	containerElement = $state<HTMLElement | null>(null);
	#placement = $state<SwipePlacement | undefined>(undefined);
	#settleTimer: ReturnType<typeof setTimeout> | undefined;
	#sectionHistory = $state.raw<readonly LeftPage[]>([]);

	readonly isSwiping = $derived(this.#placement !== undefined);

	readonly contentStyle = $derived.by((): string | undefined => {
		const placement = this.#placement;
		if (!placement) return undefined;
		return `transform: translateX(${placement.progress * 100}%); transition: ${this.#transitionOf(placement)}; box-shadow: ${swipeForegroundShadow};`;
	});

	readonly backCircleStyle = $derived.by((): string => {
		const placement = this.#placement;
		if (!placement) return '';
		const travelled = placement.progress * this.#travelPixels();
		return `transform: translateX(${travelled}px); transition: ${this.#transitionOf(placement)};`;
	});

	readonly underlayStyle = $derived.by((): string | undefined => {
		const placement = this.#placement;
		if (!placement) return undefined;
		return `transform: translateX(${underlayOffsetPercent(placement.progress)}%); transition: ${this.#transitionOf(placement)};`;
	});

	get hasSectionHistory(): boolean {
		return this.#sectionHistory.length > 0;
	}

	get previousPagePicture(): PagePicture | undefined {
		return this.#sectionHistory.at(-1)?.picture;
	}

	recordNavigation(
		fromPathname: string | undefined,
		toPathname: string | undefined,
		navigationType: string | undefined,
		moreItemHrefs: string[],
		leftPicture: PagePicture | undefined
	): void {
		this.reset();
		if (!toPathname) {
			this.#sectionHistory = [];
			return;
		}
		if (fromPathname === toPathname) return;
		const toSection = moreSectionOf(toPathname, moreItemHrefs);
		const isAtSectionRoot = toSection !== undefined && moreItemAbove(toPathname, moreItemHrefs) === undefined;
		if (!toSection || isAtSectionRoot) {
			this.#sectionHistory = [];
			return;
		}
		if (navigationType === 'popstate') {
			this.#sectionHistory = this.#sectionHistory.slice(0, -1);
			return;
		}
		const fromSection = fromPathname ? moreSectionOf(fromPathname, moreItemHrefs) : undefined;
		if (fromSection === toSection) {
			this.#sectionHistory = [...this.#sectionHistory, { picture: leftPicture }];
		} else {
			this.#sectionHistory = [];
		}
	}

	swipeOptions(target: MoreBackTarget | undefined, goBack: (target: MoreBackTarget) => void): FollowFingerSwipeOptions {
		return {
			disabled: target === undefined,
			travelPixels: () => this.#travelPixels(),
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
					if (shouldCommit && target) goBack(target);
					if (!shouldCommit || target?.kind === 'in-page') this.#placement = undefined;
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

	#travelPixels(): number {
		return this.containerElement?.offsetWidth || window.innerWidth;
	}

	#transitionOf(placement: SwipePlacement): string {
		return placement.isSettling ? swipeSettleTransition : 'none';
	}
}
