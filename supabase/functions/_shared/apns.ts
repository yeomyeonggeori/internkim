import { pkcs8FromPEM, signedJWT } from './jwt.ts';
import { sayPushNotDelivered } from './push-diagnostics.ts';
import {
	messageReplyCategory,
	replyFieldsOf,
	secureImageURLOf,
	senderOf,
	type Notification,
	type PushOutcome,
	type ReplyTarget
} from './push-vocabulary.ts';

export type ApnsKey = {
	keyID: string;
	teamID: string;
	bundleID: string;
	privateKey: string;
	environment: 'production' | 'sandbox';
};

const halfAnHour = 1800;
const collapseIDByteLimit = 64;

let held: { token: string; issuedAt: number; keyID: string } | null = null;

export function apnsHostOf(key: ApnsKey): string {
	return key.environment === 'sandbox' ? 'api.sandbox.push.apple.com' : 'api.push.apple.com';
}

export function outcomeOfApnsAnswer(status: number, reason: string): PushOutcome {
	if (status >= 200 && status < 300) return 'delivered';
	if (status === 410) return 'gone';
	if (status === 400 && (reason === 'BadDeviceToken' || reason === 'DeviceTokenNotForTopic')) return 'gone';
	return 'refused';
}

export function apnsCollapseID(notification: Notification): string {
	const messageID = notification.messageID ?? '';
	return new TextEncoder().encode(messageID).length <= collapseIDByteLimit ? messageID : '';
}

export function apnsPayload(notification: Notification): Record<string, unknown> {
	const payload = withReply(withImage(alertPayload(notification), secureImageURLOf(notification)), notification.reply);
	const withdrawnMessageIDs = notification.withdrawnMessageIDs ?? [];
	if (withdrawnMessageIDs.length === 0) return payload;
	return {
		...payload,
		aps: { ...(payload.aps as Record<string, unknown>), 'mutable-content': 1 },
		withdrawnMessageIDs
	};
}

function withReply(payload: Record<string, unknown>, reply: ReplyTarget | undefined): Record<string, unknown> {
	if (!reply) return payload;
	const aps = typeof payload.aps === 'object' && payload.aps !== null ? payload.aps : {};
	return { ...payload, aps: { ...aps, category: messageReplyCategory }, ...replyFieldsOf(reply) };
}

function withImage(payload: Record<string, unknown>, imageURL: string): Record<string, unknown> {
	if (!imageURL) return payload;
	const aps = typeof payload.aps === 'object' && payload.aps !== null ? payload.aps : {};
	return { ...payload, aps: { ...aps, 'mutable-content': 1 }, imageURL };
}

function alertPayload(notification: Notification): Record<string, unknown> {
	const aps: Record<string, unknown> = {
		alert: { title: notification.title, body: notification.body },
		sound: 'default',
		'thread-id': notification.tag
	};
	const sender = senderOf(notification);
	if (!sender) return { aps, openPath: notification.openPath };
	return {
		aps: { ...aps, alert: alertFromSender(notification, sender.name), 'mutable-content': 1 },
		openPath: notification.openPath,
		senderName: sender.name,
		pictureURL: sender.pictureURL
	};
}

function alertFromSender(notification: Notification, senderName: string): Record<string, string> {
	if (senderName === notification.title) return { title: notification.title, body: notification.body };
	const body = notification.body ? `${notification.title}\n${notification.body}` : notification.title;
	return { title: senderName, body };
}

export async function apnsAuthorization(key: ApnsKey, nowInSeconds: number): Promise<string> {
	if (held && held.keyID === key.keyID && nowInSeconds - held.issuedAt < halfAnHour) {
		return `bearer ${held.token}`;
	}
	const signingKey = await crypto.subtle.importKey(
		'pkcs8',
		pkcs8FromPEM(key.privateKey) as BufferSource,
		{ name: 'ECDSA', namedCurve: 'P-256' },
		false,
		['sign']
	);
	const token = await signedJWT(
		{ alg: 'ES256', kid: key.keyID },
		{ iss: key.teamID, iat: nowInSeconds },
		signingKey,
		{ name: 'ECDSA', hash: 'SHA-256' }
	);
	held = { token, issuedAt: nowInSeconds, keyID: key.keyID };
	return `bearer ${token}`;
}

export function forgetApnsAuthorization(): void {
	held = null;
}

export async function sendApns(
	deviceToken: string,
	notification: Notification,
	key: ApnsKey,
	nowInSeconds: number
): Promise<PushOutcome> {
	if (deviceToken === '') return 'gone';

	let authorization: string;
	try {
		authorization = await apnsAuthorization(key, nowInSeconds);
	} catch (failure) {
		sayPushNotDelivered({ channel: 'apns', address: deviceToken, stage: 'authorization', outcome: 'refused', failure });
		return 'refused';
	}

	const collapseID = apnsCollapseID(notification);
	try {
		const response = await fetch(`https://${apnsHostOf(key)}/3/device/${deviceToken}`, {
			method: 'POST',
			headers: {
				authorization,
				'apns-topic': key.bundleID,
				'apns-push-type': 'alert',
				'apns-priority': '10',
				'content-type': 'application/json',
				...(collapseID ? { 'apns-collapse-id': collapseID } : {})
			},
			body: JSON.stringify(apnsPayload(notification))
		});
		const reason = await refusalReason(response);
		const outcome = outcomeOfApnsAnswer(response.status, reason);
		if (outcome !== 'delivered') {
			sayPushNotDelivered({
				channel: 'apns',
				address: deviceToken,
				stage: 'answer',
				outcome,
				status: response.status,
				reason
			});
		}
		return outcome;
	} catch (failure) {
		sayPushNotDelivered({ channel: 'apns', address: deviceToken, stage: 'request', outcome: 'refused', failure });
		return 'refused';
	}
}

async function refusalReason(response: Response): Promise<string> {
	if (response.ok) return '';
	const answered = (await response.json().catch(() => null)) as { reason?: unknown } | null;
	return typeof answered?.reason === 'string' ? answered.reason : '';
}
