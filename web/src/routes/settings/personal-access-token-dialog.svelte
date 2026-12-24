<script lang="ts">
	import { Button } from '$lib/components/ui/button';
	import * as Dialog from '$lib/components/ui/dialog';
	import * as Field from '$lib/components/ui/field';
	import { Input } from '$lib/components/ui/input';
	import * as ToggleGroup from '$lib/components/ui/toggle-group';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { issuePersonalAccessToken } from '$lib/member/personal-access-tokens';
	import {
		fullPublicAPIPermission,
		publicAPIPermissionOf,
		publicAPIPermissions,
		type PublicAPIPermission
	} from '$lib/public-api-permission';
	import { userFacingFailure } from '$lib/user-facing-failure';
	import { toast } from 'svelte-sonner';
	import { companySettingsText } from './text';

	let {
		open = $bindable(false),
		permissionLabels,
		onIssued
	}: {
		open?: boolean;
		permissionLabels: Record<PublicAPIPermission, string>;
		onIssued: (token: string) => Promise<void>;
	} = $props();

	const text = createPageText(companySettingsText);
	const fieldID = $props.id();

	let name = $state('');
	let permission = $state<PublicAPIPermission>(fullPublicAPIPermission);
	let isIssuing = $state(false);

	function choosePermission(chosen: string) {
		permission = publicAPIPermissionOf(chosen) ?? permission;
	}

	async function issue(event: SubmitEvent) {
		event.preventDefault();
		const wantedName = name.trim();
		if (!wantedName) {
			toast.error(text.personalAccessTokenNeedsName);
			return;
		}
		isIssuing = true;
		try {
			const token = await issuePersonalAccessToken(wantedName, permission);
			name = '';
			open = false;
			toast.success(text.personalAccessTokenIssued);
			await onIssued(token);
		} catch (error) {
			toast.error(userFacingFailure('settings personal access tokens request failed', error, { failed: text.personalAccessTokenFailed }));
		} finally {
			isIssuing = false;
		}
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="break-keep sm:max-w-md">
		<form class="grid gap-4" onsubmit={issue}>
			<Dialog.Header>
				<Dialog.Title>{text.issuePersonalAccessToken}</Dialog.Title>
				<Dialog.Description>{text.personalAccessTokenShownOnceAhead}</Dialog.Description>
			</Dialog.Header>
			<Field.Field>
				<Field.Label for="name-{fieldID}">{text.personalAccessTokenName}</Field.Label>
				<Input
					id="name-{fieldID}"
					bind:value={name}
					placeholder={text.personalAccessTokenNamePlaceholder}
					maxlength={64}
					disabled={isIssuing}
				/>
			</Field.Field>
			<Field.Field>
				<Field.Label id="permission-{fieldID}">{text.personalAccessTokenPermission}</Field.Label>
				<ToggleGroup.Root
					type="single"
					variant="outline"
					spacing={1.5}
					aria-labelledby="permission-{fieldID}"
					bind:value={() => permission, choosePermission}
					disabled={isIssuing}
					class="flex-wrap"
				>
					{#each publicAPIPermissions as option (option)}
						<ToggleGroup.Item value={option} class="flex-auto">{permissionLabels[option]}</ToggleGroup.Item>
					{/each}
				</ToggleGroup.Root>
			</Field.Field>
			<Dialog.Footer class="flex-row justify-end">
				<Button type="button" variant="outline" onclick={() => (open = false)}>{text.cancel}</Button>
				<Button type="submit" disabled={isIssuing}>{text.issuePersonalAccessToken}</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
