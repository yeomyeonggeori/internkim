import { invokeTool } from '$lib/public-api-call';
import { sealSecretField, type SecretRequirement, type SecretSealing } from './secret';

export async function keepSecret(requirement: SecretRequirement, values: Record<string, string>): Promise<void> {
	const sealing = await invokeTool<SecretSealing>('secret_sealing_key_get', {});
	const secretFields = await Promise.all(
		requirement.secretFields.map(async (label) => ({
			label,
			sealed: await sealSecretField(values[label] ?? '', sealing, requirement, label)
		}))
	);
	await invokeTool('secret_add', {
		owner: requirement.owner,
		name: requirement.name,
		purpose: requirement.purpose,
		bindingKind: requirement.binding.kind,
		bindingTarget: requirement.binding.target,
		plainFields: requirement.plainFields.map((label) => ({ label, value: values[label] ?? '' })),
		secretFields
	});
}
