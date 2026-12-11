import { healthPath } from '../../.dependency/blueclaw/chatd/src/server.ts';
import { reasonOf } from './failure';
import { asAHostService } from './host-service-token';
export const chatdRestartWaitMilliseconds = 30_000;

const firstPauseMilliseconds = 250;
const longestPauseMilliseconds = 4_000;
const refusedConnectionCodes = new Set(['ConnectionRefused', 'ECONNREFUSED']);
const takingMessagesAnswerMilliseconds = 2_000;

export type TakingMessagesWait = { pauseMilliseconds: number; reportEveryMilliseconds: number; giveUpAfterMilliseconds: number };

export const takingMessagesWait: TakingMessagesWait = { pauseMilliseconds: 500, reportEveryMilliseconds: 10_000, giveUpAfterMilliseconds: 90_000 };

export async function untilChatdTakesMessages(
	chatdBaseURL: string,
	report: (line: string) => void,
	wait: TakingMessagesWait = takingMessagesWait
): Promise<boolean> {
	const startedAt = Date.now();
	let reportedAt = startedAt;
	while (!(await isTakingMessages(`${chatdBaseURL}${healthPath}`))) {
		const waitedMilliseconds = Date.now() - startedAt;
		if (waitedMilliseconds >= wait.giveUpAfterMilliseconds) return false;
		if (Date.now() - reportedAt >= wait.reportEveryMilliseconds) {
			reportedAt = Date.now();
			report(`chatd at ${chatdBaseURL} does not take messages yet after ${Math.round(waitedMilliseconds / 1000)} s`);
		}
		await Bun.sleep(wait.pauseMilliseconds);
	}
	return true;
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
