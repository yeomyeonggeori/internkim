import { z } from 'zod';
import { additionalDataOf, sealToBox, type SealPurpose } from '$lib/company/seal-to-box';
import type { SealedSecret } from '$lib/company/box';

export enum SecretBindingKind {
	Origin = 'origin',
	App = 'app',
	Host = 'host'
}

export enum SecretOwner {
	Requester = 'requester',
	Company = 'company'
}

export type SecretBinding = { kind: SecretBindingKind; target: string };

export type SecretPlace = { owner: SecretOwner; name: string; binding: SecretBinding };

export type SecretRequirement = SecretPlace & {
	purpose: string;
	plainFields: string[];
	secretFields: string[];
};

export type SecretSealing = { companyID: string; memberID: string; sealingKey: string };

export const secretCredentialKind = 'secret';
export const secretNameMaximumLength = 64;
export const secretPurposeMaximumLength = 200;
export const secretFieldLabelMaximumLength = 64;
export const secretFieldsMaximumCount = 5;
export const secretBindingTargetMaximumLength = 253;
export const secretValueMaximumLength = 1024;

const secretSealInformation = 'internkim secret';
const hostPattern = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*(:[0-9]{1,5})?$/;

export function secretOwnerOrRequester(offered: SecretOwner | null | undefined): SecretOwner {
	return offered ?? SecretOwner.Requester;
}

export function secretPurposeOf(sealing: SecretSealing, place: SecretPlace, field: string): SealPurpose {
	const { owner, name, binding } = place;
	return {
		information: secretSealInformation,
		additionalData: additionalDataOf(sealing.companyID, secretOwnerIDOf(sealing, owner), secretCredentialKind, name, field, binding.kind, binding.target)
	};
}

export function secretOwnerIDOf(holder: Pick<SecretSealing, 'companyID' | 'memberID'>, owner: SecretOwner): string {
	return owner === SecretOwner.Company ? holder.companyID : holder.memberID;
}

export function sealSecretField(value: string, sealing: SecretSealing, place: SecretPlace, field: string): Promise<SealedSecret> {
	return sealToBox(value, sealing.sealingKey, secretPurposeOf(sealing, place, field));
}

export function boundSecretBinding(kind: SecretBindingKind, offeredTarget: string): SecretBinding | null {
	const target = offeredTarget.trim();
	if (!target || target.length > secretBindingTargetMaximumLength) return null;
	if (kind === SecretBindingKind.App) return { kind, target };
	if (kind === SecretBindingKind.Origin) return originBindingOf(target);
	return hostBindingOf(target);
}

export function secretFieldsFault(plainFields: string[], secretFields: string[]): string | null {
	const labels = [...plainFields, ...secretFields].map((label) => label.trim());
	if (secretFields.length === 0) return 'a secret withholds at least one field';
	if (labels.length > secretFieldsMaximumCount) return `a secret has at most ${secretFieldsMaximumCount} fields`;
	if (labels.some((label) => !label || label.length > secretFieldLabelMaximumLength)) {
		return `a field label is 1 to ${secretFieldLabelMaximumLength} characters`;
	}
	if (new Set(labels).size !== labels.length) return 'each field of a secret has a label of its own';
	return null;
}

const offeredRequirementSchema = z.object({
	name: z.string().trim().min(1),
	purpose: z.string().trim().min(1),
	bindingKind: z.enum(SecretBindingKind),
	bindingTarget: z.string(),
	owner: z.enum(SecretOwner).nullish(),
	plainFields: z.array(z.string()).nullish(),
	secretFields: z.array(z.string())
});

export function readSecretRequirement(offered: unknown): SecretRequirement | null {
	const parsed = offeredRequirementSchema.safeParse(offered);
	if (!parsed.success) return null;
	const binding = boundSecretBinding(parsed.data.bindingKind, parsed.data.bindingTarget);
	const plainFields = parsed.data.plainFields ?? [];
	if (!binding || secretFieldsFault(plainFields, parsed.data.secretFields)) return null;
	return {
		owner: secretOwnerOrRequester(parsed.data.owner),
		name: parsed.data.name,
		purpose: parsed.data.purpose,
		binding,
		plainFields,
		secretFields: parsed.data.secretFields
	};
}

function originBindingOf(target: string): SecretBinding | null {
	const address = parsedAddress(target.includes('://') ? target : `https://${target}`);
	if (!address || address.protocol !== 'https:' || address.username || address.password) return null;
	return { kind: SecretBindingKind.Origin, target: address.origin };
}

function hostBindingOf(target: string): SecretBinding | null {
	const host = target.toLowerCase();
	if (!hostPattern.test(host)) return null;
	return { kind: SecretBindingKind.Host, target: host };
}

function parsedAddress(text: string): URL | null {
	try {
		return new URL(text);
	} catch {
		return null;
	}
}
