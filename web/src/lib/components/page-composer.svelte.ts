import { untrack } from 'svelte';

class PageComposer {
	#claims = $state(0);

	get isClaimed(): boolean {
		return this.#claims > 0;
	}

	claim(): () => void {
		untrack(() => (this.#claims += 1));
		return () => untrack(() => (this.#claims -= 1));
	}
}

export const pageComposer = new PageComposer();
