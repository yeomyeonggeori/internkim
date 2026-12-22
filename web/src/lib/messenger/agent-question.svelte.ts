import type { OutgoingMessage } from '$lib/components/channel/channel-composer.svelte';

type PendingQuestion = { channelID: string; message: OutgoingMessage };

class AgentQuestion {
	#pending = $state<PendingQuestion | undefined>(undefined);

	get isPending(): boolean {
		return this.#pending !== undefined;
	}

	ask(channelID: string, message: OutgoingMessage): void {
		this.#pending = { channelID, message };
	}

	take(channelID: string): OutgoingMessage | undefined {
		const pending = this.#pending;
		if (!pending || pending.channelID !== channelID) return undefined;
		this.#pending = undefined;
		return pending.message;
	}
}

export const agentQuestion = new AgentQuestion();
