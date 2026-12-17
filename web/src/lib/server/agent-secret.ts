import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { SecretBindingKind, SecretOwner, secretCredentialKind, secretOwnerIDOf } from '$lib/secret/secret';
import { secretAddInputSchema } from './public-api/catalog/secret';
import {
	keepSealedSecret,
	keptSecretSchema,
	refusalToKeep,
	refuseUnlessAnAdministratorKeepsTheCompanys,
	refusedUnlessBound,
	type KeptSecret,
	type SecretHolder
} from './public-api/record/secret-tools';
import { TargetMissing, refusalOfPostgresError } from './public-api/refusal';

export const hostSecretQuerySchema = z
	.object({
		email: z.string().trim().toLowerCase().min(1),
		owner: z.enum(SecretOwner),
		name: z.string().trim().min(1).optional(),
		bindingKind: z.enum(SecretBindingKind).optional(),
		bindingTarget: z.string().trim().min(1).optional()
	})
	.refine((query) => query.name !== undefined || (query.bindingKind !== undefined && query.bindingTarget !== undefined));

export const hostSecretWriteSchema = secretAddInputSchema.omit({ owner: true, purpose: true }).extend({
	email: z.string().trim().toLowerCase().min(1),
	owner: z.enum(SecretOwner),
	purpose: secretAddInputSchema.shape.purpose.optional()
});

export type HostSecretQuery = z.infer<typeof hostSecretQuerySchema>;

export type HostSecretWrite = z.infer<typeof hostSecretWriteSchema>;

type HostSecret = Omit<KeptSecret, 'binding'> & { name: string; bindingKind: SecretBindingKind; bindingTarget: string };

export type HostSecrets = { ownerID: string; secrets: HostSecret[]; keepRefusal?: string };

type SecretAsker = SecretHolder & { isAdministrator: boolean };

type AskingMember = { id: string; is_admin: boolean };

type KeptSecretRow = { name: string; settings: unknown };

export async function secretsForHost(client: SupabaseClient, companyID: string, query: HostSecretQuery): Promise<HostSecrets> {
	const asker = await askerOf(client, companyID, query.email, query.owner);
	const rows = await rowsAskedFor(client, asker, query);
	return {
		ownerID: secretOwnerIDOf(asker, asker.owner),
		secrets: rows.map(hostSecretOfRow),
		keepRefusal: refusalToKeep(asker.owner, asker.isAdministrator)
	};
}

export async function keepSecretForHost(client: SupabaseClient, companyID: string, write: HostSecretWrite, now: Date): Promise<HostSecrets> {
	const { email, owner, purpose, ...entry } = write;
	const asker = await askerOf(client, companyID, email, owner);
	refuseUnlessAnAdministratorKeepsTheCompanys(owner, asker.isAdministrator);
	const keptPurpose = purpose ?? (await purposeAlreadyKept(client, asker, entry.name));
	const kept = await keepSealedSecret(client, asker, { ...entry, purpose: keptPurpose }, now);
	return { ownerID: secretOwnerIDOf(asker, owner), secrets: [hostSecretOf(entry.name, kept)] };
}

async function askerOf(client: SupabaseClient, companyID: string, email: string, owner: SecretOwner): Promise<SecretAsker> {
	const { data, error } = await client
		.from('member')
		.select('id, is_admin')
		.eq('company_id', companyID)
		.eq('email', email)
		.maybeSingle<AskingMember>();
	if (error) throw refusalOfPostgresError(error);
	if (!data) throw new TargetMissing(`nobody at this company goes by ${email}`);
	return { companyID, memberID: data.id, owner, isAdministrator: data.is_admin };
}

async function rowsAskedFor(client: SupabaseClient, holder: SecretHolder, query: HostSecretQuery): Promise<KeptSecretRow[]> {
	let asked = secretsKeptBy(client, holder);
	if (query.name !== undefined) asked = asked.eq('name', query.name);
	if (query.bindingKind !== undefined && query.bindingTarget !== undefined) {
		const binding = refusedUnlessBound(query.bindingKind, query.bindingTarget);
		asked = asked.eq('settings->binding->>kind', binding.kind).eq('settings->binding->>target', binding.target);
	}
	const { data, error } = await asked.order('name').returns<KeptSecretRow[]>();
	if (error) throw refusalOfPostgresError(error);
	return data ?? [];
}

async function purposeAlreadyKept(client: SupabaseClient, holder: SecretHolder, name: string): Promise<string> {
	const { data, error } = await secretsKeptBy(client, holder).eq('name', name).maybeSingle<KeptSecretRow>();
	if (error) throw refusalOfPostgresError(error);
	return data ? keptSecretSchema.parse(data.settings).purpose : '';
}

function secretsKeptBy(client: SupabaseClient, holder: SecretHolder) {
	const secrets = client.from('credential').select('name, settings').eq('kind', secretCredentialKind);
	if (holder.owner === SecretOwner.Company) return secrets.eq('company_id', holder.companyID);
	return secrets.eq('member_id', holder.memberID);
}

function hostSecretOfRow(row: KeptSecretRow): HostSecret {
	return hostSecretOf(row.name, keptSecretSchema.parse(row.settings));
}

function hostSecretOf(name: string, kept: KeptSecret): HostSecret {
	const { binding, ...rest } = kept;
	return { name, bindingKind: binding.kind, bindingTarget: binding.target, ...rest };
}
