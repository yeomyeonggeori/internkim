import { withReturnPath } from '$lib/return-path';

export type WebAuthSession = {
	authenticated: boolean;
	email: string;
	canViewTasks: boolean;
	cloudflareLoginURL: string;
	isUnavailable: boolean;
};

type SessionResponse = {
	authenticated?: boolean;
	email?: string;
	canViewTasks?: boolean;
	cloudflareLoginURL?: string;
};

export function cloudflareLoginURLFor(returnPath: string): string {
	return withReturnPath('/auth/cloudflare/start', returnPath);
}

export function signedOutSession(returnPath: string, isUnavailable: boolean): WebAuthSession {
	return {
		authenticated: false,
		email: '',
		canViewTasks: false,
		cloudflareLoginURL: cloudflareLoginURLFor(returnPath),
		isUnavailable
	};
}

export function webAuthSessionFrom(response: SessionResponse, returnPath: string): WebAuthSession {
	return {
		authenticated: Boolean(response.authenticated),
		email: response.email ?? '',
		canViewTasks: response.canViewTasks === true,
		cloudflareLoginURL: response.cloudflareLoginURL || cloudflareLoginURLFor(returnPath),
		isUnavailable: false
	};
}
