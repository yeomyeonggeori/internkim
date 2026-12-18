import { invokeTool } from '$lib/public-api-call';

export type StoppedRun = { taskRunID: string; isStopped: boolean };

export function stopRun(taskRunID: string): Promise<StoppedRun> {
	return invokeTool<StoppedRun>('host_run_stop', { taskRunID });
}
