export class CRMApiError extends Error {
	constructor(
		message: string,
		readonly status: number,
		readonly code: string
	) {
		super(message);
		this.name = 'CRMApiError';
	}
}

export function isPermissionDenial(error: unknown): boolean {
	return error instanceof CRMApiError && (error.status === 401 || error.status === 403);
}
