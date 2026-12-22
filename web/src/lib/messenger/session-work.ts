import { invokeTool } from '$lib/public-api-call';

export type SessionWorkTarget = { conversationID: string; threadRootID: string };

export async function stopSessionWork(target: SessionWorkTarget): Promise<void> {
	await invokeTool('host_session_stop', target);
}
