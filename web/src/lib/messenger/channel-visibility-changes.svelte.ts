import { changeChannel, type ChannelChange } from '$lib/messenger/messenger-api';

export type ChannelVisibility = NonNullable<ChannelChange['visibility']>;

class ChannelVisibilityChanges {
	#pending = $state<ReadonlyMap<string, ChannelVisibility>>(new Map());

	isChanging(channelID: string): boolean {
		return this.#pending.has(channelID);
	}

	async change(channelID: string, visibility: ChannelVisibility): Promise<void> {
		this.#pending = new Map(this.#pending).set(channelID, visibility);
		try {
			await changeChannel(channelID, { visibility });
		} finally {
			const remaining = new Map(this.#pending);
			remaining.delete(channelID);
			this.#pending = remaining;
		}
	}
}

export const channelVisibilityChanges = new ChannelVisibilityChanges();
