import type { Addressing } from './acp-session';
import type { InboundMessage } from './inbound-message';
import type { WorkWatcher } from './tool-progress';

export const awaitedPromptToldAgainMilliseconds = 10_000;
const directConversationType = 'direct';

type AwaitedPrompt = { addressing: Addressing; promptID: string; telling: ReturnType<typeof setInterval> };

export class AwaitedPrompts {
	private readonly awaited = new Map<string, AwaitedPrompt>();

	constructor(private readonly work: WorkWatcher | undefined) {}

	begin(key: string, inbound: InboundMessage): void {
		const { work } = this;
		const { addressing, messageID: promptID } = inbound;
		if (!work || promptID === '' || addressing.conversationType !== directConversationType || this.awaited.has(key)) return;
		const tell = () => work.working(addressing, { promptID, steps: [] });
		const telling = setInterval(tell, awaitedPromptToldAgainMilliseconds);
		telling.unref();
		this.awaited.set(key, { addressing, promptID, telling });
		tell();
	}

	end(key: string): void {
		const prompt = this.awaited.get(key);
		if (!prompt) return;
		clearInterval(prompt.telling);
		this.awaited.delete(key);
		this.work?.said(prompt.addressing, { promptID: prompt.promptID, isStillWorking: false });
	}
}
