import type { Action } from 'svelte/action';

const quietAfterMilliseconds = 150;
const trackpadEvents = ['wheel', 'gesturestart', 'gesturechange'] as const;

export class LightboxTrackpadActivity {
	isActive = $state(false);
	#quietTimer: ReturnType<typeof setTimeout> | undefined;

	touch(): void {
		this.isActive = true;
		clearTimeout(this.#quietTimer);
		this.#quietTimer = setTimeout(() => (this.isActive = false), quietAfterMilliseconds);
	}

	stop(): void {
		clearTimeout(this.#quietTimer);
		this.isActive = false;
	}
}

export const tracksTrackpadActivity: Action<HTMLElement, LightboxTrackpadActivity> = (node, activity) => {
	const touch = () => activity.touch();
	for (const name of trackpadEvents) node.addEventListener(name, touch, { passive: true });
	return {
		destroy() {
			for (const name of trackpadEvents) node.removeEventListener(name, touch);
			activity.stop();
		}
	};
};
