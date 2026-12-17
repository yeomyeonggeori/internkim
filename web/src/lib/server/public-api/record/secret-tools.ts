import { z } from 'zod';
import type { SupabaseClient } from '@supabase/supabase-js';
import { sealedSecretSchema } from '$lib/company/box';
import { keyringOf } from '$lib/server/box';
import {
	SecretBindingKind,
	SecretOwner,
	boundSecretBinding,
	secretCredentialKind,
	secretFieldsFault,
	secretOwnerOrRequester,
	type SecretBinding
} from '$lib/secret/secret';
import type {
	SecretAddInput,
	SecretDeleteInput,
	SecretListResult,
	SecretResult,
	SecretSealingKeyResult
} from '../catalog/secret';
import type { RecordContext } from './company';
import { AccessRefused, InputRefused, RecordRuleBroken, TargetMissing, refusalOfPostgresError } from '../refusal';

export const keptSecretSchema = z.object({
	purpose: z.string(),
	binding: z.object({ kind: z.enum(SecretBindingKind), target: z.string() }),
	plainFields: z.array(z.object({ label: z.string(), value: z.string() })),
	secretFields: z.array(z.object({ label: z.string(), sealed: sealedSecretSchema })),
	keptAt: z.string()
});

export type KeptSecret = z.infer<typeof keptSecretSchema>;

export type SecretHolder = { companyID: string; memberID: string; owner: SecretOwner };

export type SealedSecretEntry = Omit<SecretAddInput, 'owner'>;

type SecretRow = { id: string; name: string; company_id: string | null; settings: unknown };

type OwnerColumns = { member_id: string | null; company_id: string | null };

const secretColumns = 'id, name, company_id, settings';

const noCompanyKey = 'the company keeps no company key yet, so a secret cannot be sealed; its computer makes one when it is first connected';

const onlyAnAdministratorKeepsCompanySecrets = "only an administrator may enter or delete the company's secrets";

export async function secretSealingKeyGet(context: RecordContext): Promise<SecretSealingKeyResult> {
	const sealingKey = await companySealingKey(context.accountDirectory, context.companyID);
	return { companyID: context.companyID, memberID: context.requesterID, sealingKey };
}

export async function secretAdd(context: RecordContext, input: SecretAddInput): Promise<SecretResult> {
	const owner = secretOwnerOrRequester(input.owner);
	refuseUnlessTheRequesterMayKeep(context, owner);
	const holder = { companyID: context.companyID, memberID: context.requesterID, owner };
	const kept = await keepSealedSecret(context.accountDirectory, holder, input, context.now);
	return answeredSecret(owner, input.name, kept);
}

export async function keepSealedSecret(directory: SupabaseClient, holder: SecretHolder, entry: SealedSecretEntry, now: Date): Promise<KeptSecret> {
	const binding = refusedUnlessBound(entry.bindingKind, entry.bindingTarget);
	refuseUnlessFieldsAreWellShaped(entry);
	await refuseUnlessSealedToTheCompanyKey(directory, holder.companyID, entry);
	const kept: KeptSecret = {
		purpose: entry.purpose,
		binding,
		plainFields: entry.plainFields,
		secretFields: entry.secretFields,
		keptAt: now.toISOString()
	};
	const { error } = await directory.from('credential').upsert(
		{ ...ownerColumnsOf(holder), kind: secretCredentialKind, name: entry.name, settings: kept },
		{ onConflict: conflictTargetOf(holder.owner) }
	);
	if (error) throw refusalOfPostgresError(error);
	return kept;
}

export function refusalToKeep(owner: SecretOwner, isAdministrator: boolean): string | undefined {
	if (owner === SecretOwner.Company && !isAdministrator) return onlyAnAdministratorKeepsCompanySecrets;
	return undefined;
}

export function refuseUnlessAnAdministratorKeepsTheCompanys(owner: SecretOwner, isAdministrator: boolean): void {
	const refusal = refusalToKeep(owner, isAdministrator);
	if (refusal) throw new AccessRefused(refusal);
}

export function refusedUnlessBound(kind: SecretBindingKind, target: string): SecretBinding {
	const binding = boundSecretBinding(kind, target);
	if (!binding) throw new InputRefused(`${target} is no ${kind} a secret can be bound to`);
	return binding;
}

export async function secretList(context: RecordContext): Promise<SecretListResult> {
	const { data, error } = await secretsReadableBy(context).order('name').returns<SecretRow[]>();
	if (error) throw refusalOfPostgresError(error);
	const secrets = (data ?? []).map(answeredRow);
	return { count: secrets.length, secrets };
}

export async function secretDelete(context: RecordContext, input: SecretDeleteInput): Promise<SecretResult> {
	if (input.owner) refuseUnlessTheRequesterMayKeep(context, input.owner);
	const row = await secretNamed(context, input.secretHint, input.owner);
	const { error } = await context.accountDirectory.from('credential').delete().eq('id', row.id);
	if (error) throw refusalOfPostgresError(error);
	return answeredRow(row);
}

function secretsReadableBy(context: RecordContext) {
	return context.caller
		.from('credential')
		.select(secretColumns)
		.eq('kind', secretCredentialKind)
		.or(`member_id.eq.${context.requesterID},company_id.eq.${context.companyID}`);
}

function refuseUnlessTheRequesterMayKeep(context: RecordContext, owner: SecretOwner): void {
	const requester = context.people.find((person) => person.personID === context.requesterID);
	refuseUnlessAnAdministratorKeepsTheCompanys(owner, requester?.isAdmin === true);
}

function ownerColumnsOf(holder: SecretHolder): OwnerColumns {
	if (holder.owner === SecretOwner.Company) return { member_id: null, company_id: holder.companyID };
	return { member_id: holder.memberID, company_id: null };
}

function conflictTargetOf(owner: SecretOwner): string {
	return owner === SecretOwner.Company ? 'company_id,kind,name' : 'member_id,kind,name';
}

function ownerOfRow(row: SecretRow): SecretOwner {
	return row.company_id ? SecretOwner.Company : SecretOwner.Requester;
}

async function companySealingKey(directory: SupabaseClient, companyID: string): Promise<string> {
	const keyring = await keyringOf(directory, companyID);
	if (!keyring) throw new RecordRuleBroken(noCompanyKey);
	return keyring.sealingKey;
}

function refuseUnlessFieldsAreWellShaped(input: SealedSecretEntry): void {
	const fault = secretFieldsFault(
		input.plainFields.map((field) => field.label),
		input.secretFields.map((field) => field.label)
	);
	if (fault) throw new InputRefused(fault);
}

async function refuseUnlessSealedToTheCompanyKey(directory: SupabaseClient, companyID: string, input: SealedSecretEntry): Promise<void> {
	const sealingKey = await companySealingKey(directory, companyID);
	const misSealed = input.secretFields.find((field) => field.sealed.recipient !== sealingKey);
	if (misSealed) throw new InputRefused(`${misSealed.label} was sealed to a key other than the company key; seal it again with secret_sealing_key_get`);
}

async function secretNamed(context: RecordContext, name: string, owner: SecretOwner | undefined): Promise<SecretRow> {
	const { data, error } = await secretsReadableBy(context).eq('name', name).returns<SecretRow[]>();
	if (error) throw refusalOfPostgresError(error);
	const named = (data ?? []).filter((row) => !owner || ownerOfRow(row) === owner);
	if (named.length > 1) {
		throw new InputRefused(`both the requester and the company keep a secret called ${name}; say whose with owner`);
	}
	if (named.length === 0) {
		throw new TargetMissing(`no secret the requester may reach is called ${name}; secret_list names the ones they keep`);
	}
	return named[0];
}

function answeredRow(row: SecretRow): SecretResult {
	return answeredSecret(ownerOfRow(row), row.name, keptSecretSchema.parse(row.settings));
}

function answeredSecret(owner: SecretOwner, name: string, kept: KeptSecret): SecretResult {
	return {
		owner,
		name,
		purpose: kept.purpose,
		bindingKind: kept.binding.kind,
		bindingTarget: kept.binding.target,
		plainFields: kept.plainFields,
		secretFields: kept.secretFields.map((field) => field.label),
		keptAt: kept.keptAt
	};
}
