import { hashOf } from '$lib/server/control-plane';

const secretPrefix = 'ikw_';
const secretPattern = /^ikw_[0-9a-f]{64}$/;

export function mintedWebhookSecret(): string {
	const bytes = crypto.getRandomValues(new Uint8Array(32));
	return secretPrefix + [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function webhookAddressOf(appAddress: string, secret: string): string {
	return `${appAddress}/api/v1/hooks/${secret}`;
}

export async function webhookAddressHashOf(secret: string): Promise<string | null> {
	return secretPattern.test(secret) ? hashOf(secret) : null;
}
