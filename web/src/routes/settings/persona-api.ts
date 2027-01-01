import { adminApiFetch } from '$lib/admin-api';
import { isSupabaseConfigured } from '$lib/supabase';
import { invokeTool } from '$lib/public-api-call';
import type { ProfileChange } from '$lib/persona/user-draft';
import type { AgentUser } from '../admin/admin-types';

export type AgentIdentity = {
	schemaVersion: 1;
	names: string[];
	handle?: string;
	role?: string;
	introduction?: string;
};

export function readAgentIdentity(value: unknown): AgentIdentity {
	if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('identity response is invalid');
	const record = value as Record<string, unknown>;
	if (record.schemaVersion !== 1 || !Array.isArray(record.names) || record.names.length === 0 || record.names.some((name) => typeof name !== 'string' || !name.trim())) throw new Error('identity response is invalid');
	return { schemaVersion: 1, names: [...record.names], ...readOptionalIdentityFields(record) };
}

function readOptionalIdentityFields(record: Record<string, unknown>): Omit<AgentIdentity, 'schemaVersion' | 'names'> {
	const fields = ['handle', 'role', 'introduction'] as const;
	return Object.fromEntries(fields.filter((field) => record[field] === undefined || typeof record[field] === 'string').map((field) => [field, record[field]])) as Omit<AgentIdentity, 'schemaVersion' | 'names'>;
}

export async function fetchAgentIdentity(): Promise<AgentIdentity> {
	if (isSupabaseConfigured()) return readAgentIdentity(await invokeTool('persona_identity_get', {}));
	return readAgentIdentity(await (await adminApiFetch('/persona/api/identity')).json());
}

export async function updateAgentIdentity(identity: AgentIdentity): Promise<AgentIdentity> {
	if (isSupabaseConfigured()) return readAgentIdentity(await invokeTool('persona_identity_update', identityChangeOf(identity)));
	return readAgentIdentity(await (await adminApiFetch('/persona/api/identity', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(identity) })).json());
}

export function identityChangeOf({ schemaVersion: _schemaVersion, ...change }: AgentIdentity): Omit<AgentIdentity, 'schemaVersion'> {
	return change;
}

export async function fetchMyAgentDocument(): Promise<AgentUser> {
	if (isSupabaseConfigured()) return invokeTool<AgentUser>('persona_profile_get', {});
	const response = await fetch('/persona/api/user', { credentials: 'include' });
	if (!response.ok) throw new Error(`persona user request returned ${response.status}`);
	return (await response.json()) as AgentUser;
}

export async function changeMyAgentDocument(stored: AgentUser, change: ProfileChange): Promise<AgentUser> {
	if (isSupabaseConfigured()) return invokeTool<AgentUser>('persona_profile_update', change);
	const response = await fetch('/persona/api/user', {
		method: 'POST',
		credentials: 'include',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ ...stored, ...change })
	});
	if (!response.ok) throw new Error((await response.text()).trim() || `persona user save returned ${response.status}`);
	return (await response.json()) as AgentUser;
}
