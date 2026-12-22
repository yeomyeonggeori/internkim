import { ToolRefused } from '$lib/tool-answer';

export type FailureWording = { failed: string; denied?: string };

export function isAccessDenied(error: unknown): boolean {
	return error instanceof ToolRefused && (error.status === 401 || error.status === 403);
}

export function userFacingFailure(context: string, error: unknown, wording: FailureWording): string {
	console.warn(context, error);
	if (wording.denied && isAccessDenied(error)) return wording.denied;
	return wording.failed;
}
