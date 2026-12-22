import type { Addressing } from './acp-session';
import type { InboundMessage } from './inbound-message';
import type { WorkWatcher } from './tool-progress';

export const directConversationType = 'direct';

type AwaitedPrompt = { addressing: Addressing; promptID: string };

export class AwaitedPrompts {
	private readonly awaited = new Map<string, AwaitedPrompt>();

	constructor(private readonly work: WorkWatcher | undefined) {}

	begin(key: string, { addressing, messageID: promptID }: InboundMessage): void {
		if (promptID === '' || addressing.conversationType !== directConversationType || this.awaited.has(key)) return;
		this.awaited.set(key, { addressing, promptID });
		this.work?.working(addressing, { promptID, steps: [] });
	}

	end(key: string): void {
		const prompt = this.awaited.get(key);
		if (!prompt) return;
		this.awaited.delete(key);
		this.work?.said(prompt.addressing, { promptID: prompt.promptID, isStillWorking: false });
	}
}
