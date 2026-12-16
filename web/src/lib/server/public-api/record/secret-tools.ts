import { z } from 'zod';
import { sealedSecretSchema } from '$lib/company/box';
import { keyringOf } from '$lib/server/box';
import {
	SecretBindingKind,
	boundSecretBinding,
	secretCredentialKind,
	secretFieldsFault,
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
import { InputRefused, RecordRuleBroken, TargetMissing, refusalOfPostgresError } from '../refusal';

const keptSecretSchema = z.object({
	purpose: z.string(),
	binding: z.object({ kind: z.enum(SecretBindingKind), target: z.string() }),
	plainFields: z.array(z.object({ label: z.string(), value: z.string() })),
	secretFields: z.array(z.object({ label: z.string(), sealed: sealedSecretSchema })),
	keptAt: z.string()
});

type KeptSecret = z.infer<typeof keptSecretSchema>;

type SecretRow = { name: string; settings: unknown };

const noCompanyKey = 'the company keeps no company key yet, so a secret cannot be sealed; its computer makes one when it is first connected';

export async function secretSealingKeyGet(context: RecordContext): Promise<SecretSealingKeyResult> {
	const sealingKey = await companySealingKey(context);
	return { companyID: context.companyID, memberID: context.requesterID, sealingKey };
}

export async function secretAdd(context: RecordContext, input: SecretAddInput): Promise<SecretResult> {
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
		{ member_id: context.requesterID, company_id: null, kind: secretCredentialKind, name: input.name, settings: kept },
		{ onConflict: 'member_id,kind,name' }
	);
	if (error) throw refusalOfPostgresError(error);
	return answeredSecret(input.name, kept);
}

export async function secretList(context: RecordContext): Promise<SecretListResult> {
	const { data, error } = await context.caller
		.from('credential')
		.select('name, settings')
		.eq('member_id', context.requesterID)
		.eq('kind', secretCredentialKind)
		.order('name')
		.returns<SecretRow[]>();
	if (error) throw refusalOfPostgresError(error);
	const secrets = (data ?? []).map(answeredRow);
	return { count: secrets.length, secrets };
}

export async function secretDelete(context: RecordContext, input: SecretDeleteInput): Promise<SecretResult> {
	const secret = await secretNamed(context, input.secretHint);
	const { error } = await context.accountDirectory
		.from('credential')
		.delete()
		.eq('member_id', context.requesterID)
		.eq('kind', secretCredentialKind)
		.eq('name', secret.name);
	if (error) throw refusalOfPostgresError(error);
	return secret;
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

async function secretNamed(context: RecordContext, name: string): Promise<SecretResult> {
	const { data, error } = await context.caller
		.from('credential')
		.select('name, settings')
		.eq('member_id', context.requesterID)
		.eq('kind', secretCredentialKind)
		.eq('name', name)
		.maybeSingle<SecretRow>();
	if (error) throw refusalOfPostgresError(error);
	if (!data) throw new TargetMissing(`no secret of the requester's is called ${name}; secret_list names the ones they keep`);
	return answeredRow(data);
}

function answeredRow(row: SecretRow): SecretResult {
	return answeredSecret(row.name, keptSecretSchema.parse(row.settings));
}

function answeredSecret(name: string, kept: KeptSecret): SecretResult {
	return {
		name,
		purpose: kept.purpose,
		bindingKind: kept.binding.kind,
		bindingTarget: kept.binding.target,
		plainFields: kept.plainFields,
		secretFields: kept.secretFields.map((field) => field.label),
		keptAt: kept.keptAt
	};
}
