import type { OutgoingMessage } from '$lib/components/channel/channel-composer.svelte';
import { untrack } from 'svelte';

export type ComposerDirection = {
	placeholder: string;
	send: (message: OutgoingMessage) => Promise<void>;
	isStoppable?: boolean;
	stop?: () => void;
};

class PageComposer {
	#claims = $state(0);
	#direction = $state.raw<ComposerDirection | undefined>(undefined);

	get isClaimed(): boolean {
		return this.#claims > 0;
	}

	get direction(): ComposerDirection | undefined {
		return this.#direction;
	}

	claim(): () => void {
		untrack(() => (this.#claims += 1));
		return () => untrack(() => (this.#claims -= 1));
	}

	direct(direction: ComposerDirection): () => void {
		this.#direction = direction;
		return () => {
			if (untrack(() => this.#direction) === direction) this.#direction = undefined;
		};
	}
}

export const pageComposer = new PageComposer();
