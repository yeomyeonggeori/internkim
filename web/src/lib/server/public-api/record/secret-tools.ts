import { z } from 'zod';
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

const keptSecretSchema = z.object({
	purpose: z.string(),
	binding: z.object({ kind: z.enum(SecretBindingKind), target: z.string() }),
	plainFields: z.array(z.object({ label: z.string(), value: z.string() })),
	secretFields: z.array(z.object({ label: z.string(), sealed: sealedSecretSchema })),
	keptAt: z.string()
});

type KeptSecret = z.infer<typeof keptSecretSchema>;

type SecretRow = { id: string; name: string; company_id: string | null; settings: unknown };

type OwnerColumns = { member_id: string | null; company_id: string | null };

const secretColumns = 'id, name, company_id, settings';

const noCompanyKey = 'the company keeps no company key yet, so a secret cannot be sealed; its computer makes one when it is first connected';

const onlyAnAdministratorKeepsCompanySecrets = "only an administrator may enter or delete the company's secrets";

export async function secretSealingKeyGet(context: RecordContext): Promise<SecretSealingKeyResult> {
	const sealingKey = await companySealingKey(context);
	return { companyID: context.companyID, memberID: context.requesterID, sealingKey };
}

export async function secretAdd(context: RecordContext, input: SecretAddInput): Promise<SecretResult> {
	const owner = secretOwnerOrRequester(input.owner);
	refuseUnlessTheRequesterMayKeep(context, owner);
	const binding = refusedUnlessBound(input.bindingKind, input.bindingTarget);
	refuseUnlessFieldsAreWellShaped(input);
	await refuseUnlessSealedToTheCompanyKey(context, input);
	const kept: KeptSecret = {
		purpose: input.purpose,
		binding,
		plainFields: input.plainFields,
		secretFields: input.secretFields,
		keptAt: context.now.toISOString()
	};
	const { error } = await context.accountDirectory.from('credential').upsert(
		{ ...ownerColumnsOf(context, owner), kind: secretCredentialKind, name: input.name, settings: kept },
		{ onConflict: conflictTargetOf(owner) }
	);
	if (error) throw refusalOfPostgresError(error);
	return answeredSecret(owner, input.name, kept);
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
	if (owner === SecretOwner.Requester) return;
	const requester = context.people.find((person) => person.personID === context.requesterID);
	if (requester?.isAdmin !== true) throw new AccessRefused(onlyAnAdministratorKeepsCompanySecrets);
}

function ownerColumnsOf(context: RecordContext, owner: SecretOwner): OwnerColumns {
	if (owner === SecretOwner.Company) return { member_id: null, company_id: context.companyID };
	return { member_id: context.requesterID, company_id: null };
}

function conflictTargetOf(owner: SecretOwner): string {
	return owner === SecretOwner.Company ? 'company_id,kind,name' : 'member_id,kind,name';
}

function ownerOfRow(row: SecretRow): SecretOwner {
	return row.company_id ? SecretOwner.Company : SecretOwner.Requester;
}

async function companySealingKey(context: RecordContext): Promise<string> {
	const keyring = await keyringOf(context.accountDirectory, context.companyID);
	if (!keyring) throw new RecordRuleBroken(noCompanyKey);
	return keyring.sealingKey;
}

function refusedUnlessBound(kind: SecretBindingKind, target: string): SecretBinding {
	const binding = boundSecretBinding(kind, target);
	if (!binding) throw new InputRefused(`${target} is no ${kind} a secret can be bound to`);
	return binding;
}

function refuseUnlessFieldsAreWellShaped(input: SecretAddInput): void {
	const fault = secretFieldsFault(
		input.plainFields.map((field) => field.label),
		input.secretFields.map((field) => field.label)
	);
	if (fault) throw new InputRefused(fault);
}

async function refuseUnlessSealedToTheCompanyKey(context: RecordContext, input: SecretAddInput): Promise<void> {
	const sealingKey = await companySealingKey(context);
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
