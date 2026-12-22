import type TooltipIconButton from '$lib/components/tooltip-icon-button.svelte';
import { createContext, type Component, type ComponentProps } from 'svelte';

export type FloatingActionAttributes = Omit<ComponentProps<typeof TooltipIconButton>, 'label' | 'children' | 'ref'>;

export type FloatingAction = {
	label: string;
	icon: Component;
	isPhoneOnly: boolean;
	attributes: FloatingActionAttributes;
};

export class FloatingActionState {
	#owner: FloatingAction | undefined;
	#isShown = $state(false);
	#latest = $state.raw<FloatingAction | undefined>(undefined);
	element = $state.raw<HTMLElement | null>(null);

	get isShown(): boolean {
		return this.#isShown;
	}

	get latest(): FloatingAction | undefined {
		return this.#latest;
	}

	declare(action: FloatingAction): void {
		this.#owner = action;
		this.#isShown = true;
		this.#latest = action;
	}

	withdraw(action: FloatingAction): void {
		if (this.#owner !== action) return;
		this.#owner = undefined;
		this.#isShown = false;
		this.#latest = { ...action };
	}
}

export const [getFloatingAction, setFloatingAction] = createContext<FloatingActionState>();
