type PendingQuestion = { channelID: string; text: string };

class AgentQuestion {
	#pending = $state<PendingQuestion | undefined>(undefined);

	ask(channelID: string, text: string): void {
		this.#pending = { channelID, text };
	}

	take(channelID: string): string | undefined {
		const pending = this.#pending;
		if (!pending || pending.channelID !== channelID) return undefined;
		this.#pending = undefined;
		return pending.text;
	}
}

export const agentQuestion = new AgentQuestion();
