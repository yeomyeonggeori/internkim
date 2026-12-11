import { healthPath } from '../../.dependency/blueclaw/chatd/src/server.ts';
import { reasonOf } from './failure';
import { asAHostService } from './host-service-token';
export const chatdRestartWaitMilliseconds = 30_000;

const firstPauseMilliseconds = 250;
const longestPauseMilliseconds = 4_000;
const refusedConnectionCodes = new Set(['ConnectionRefused', 'ECONNREFUSED']);
const takingMessagesPauseMilliseconds = 500;
const takingMessagesAnswerMilliseconds = 2_000;

export async function untilChatdTakesMessages(chatdBaseURL: string, pauseMilliseconds = takingMessagesPauseMilliseconds): Promise<void> {
	while (!(await isTakingMessages(`${chatdBaseURL}${healthPath}`))) await Bun.sleep(pauseMilliseconds);
}

async function isTakingMessages(healthURL: string): Promise<boolean> {
	const answer = await fetch(healthURL, { signal: AbortSignal.timeout(takingMessagesAnswerMilliseconds) }).catch(() => null);
	return answer?.ok === true;
}

export async function fetchWhenChatdListens(
	url: string,
	init: RequestInit,
	waitMilliseconds = chatdRestartWaitMilliseconds
): Promise<Response> {
	const giveUpAt = Date.now() + waitMilliseconds;
	let pauseMilliseconds = firstPauseMilliseconds;
	const asAService = await asAHostService(init);
	for (;;) {
		try {
			return await fetch(url, asAService);
		} catch (failure) {
			if (!wasRefused(failure)) throw failure;
			const remainingMilliseconds = giveUpAt - Date.now();
			if (remainingMilliseconds <= 0) throw failureAfterWaiting(failure, waitMilliseconds);
			await Bun.sleep(Math.min(pauseMilliseconds, remainingMilliseconds));
			pauseMilliseconds = Math.min(pauseMilliseconds * 2, longestPauseMilliseconds);
		}
	}
}

function wasRefused(failure: unknown): boolean {
	return (
		typeof failure === 'object' &&
		failure !== null &&
		'code' in failure &&
		typeof failure.code === 'string' &&
		refusedConnectionCodes.has(failure.code)
	);
}

function failureAfterWaiting(failure: unknown, waitMilliseconds: number): Error {
	return new Error(`nothing listened for ${waitMilliseconds / 1000} s: ${reasonOf(failure)}`);
}
