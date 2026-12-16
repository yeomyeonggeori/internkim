import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { macNotificationSettingsURL } from '$lib/notifications/open-notification-settings';

const tauriDirectory = new URL('../../../../.dependency/internkim-app/src-tauri/', import.meta.url);

type AllowedURL = { url: string };
type ScopedPermission = { identifier: string; allow: AllowedURL[] };

function jsonOf(path: string): unknown {
	return JSON.parse(readFileSync(new URL(path, tauriDirectory), 'utf8'));
}

function isScopedPermission(value: unknown): value is ScopedPermission {
	return typeof value === 'object' && value !== null && 'identifier' in value && 'allow' in value && Array.isArray(value.allow);
}

function scopedPermissionsOf(capability: unknown): ScopedPermission[] {
	if (typeof capability !== 'object' || capability === null || !('permissions' in capability)) return [];
	const { permissions } = capability;
	return Array.isArray(permissions) ? permissions.filter(isScopedPermission) : [];
}

function appIdentifierOf(configuration: unknown): string {
	if (typeof configuration !== 'object' || configuration === null || !('identifier' in configuration)) return '';
	return typeof configuration.identifier === 'string' ? configuration.identifier : '';
}

describe('the Mac app lets the page open its notification settings', () => {
	const openURLAllowances = scopedPermissionsOf(jsonOf('capabilities/notification-settings.json')).filter(
		(permission) => permission.identifier === 'opener:allow-open-url'
	);

	test('allowing the exact address the page opens', () => {
		const allowedURLs = openURLAllowances.flatMap((permission) => permission.allow.map((allowed) => allowed.url));
		expect(allowedURLs).toContain(macNotificationSettingsURL);
	});

	test('for the app the address names', () => {
		const namedApp = new URLSearchParams(macNotificationSettingsURL.split('?')[1] ?? '').get('id');
		expect(namedApp).toBe(appIdentifierOf(jsonOf('tauri.conf.json')));
	});
});
