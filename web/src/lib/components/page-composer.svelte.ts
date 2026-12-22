import type { OutgoingMessage } from '$lib/components/channel/channel-composer.svelte';
import { untrack } from 'svelte';

export type ComposerDirection = {
	placeholder: string;
	send: (message: OutgoingMessage) => Promise<void>;
	isStoppable?: boolean;
	stop?: () => void;
};

class PageComposer {
	#direction = $state.raw<ComposerDirection | undefined>(undefined);

	get direction(): ComposerDirection | undefined {
		return this.#direction;
	}

	direct(direction: ComposerDirection): () => void {
		this.#direction = direction;
		return () => {
			if (untrack(() => this.#direction) === direction) this.#direction = undefined;
		};
	}
}

export const pageComposer = new PageComposer();
