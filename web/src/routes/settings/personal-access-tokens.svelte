<script lang="ts">
	import { page } from '$app/state';
	import PageNotice from '$lib/components/page-notice.svelte';
	import { Button } from '$lib/components/ui/button';
	import { CopyButton } from '$lib/components/ui/copy-button';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { forgetPersonalAccessToken, type PersonalAccessToken } from '$lib/member/personal-access-tokens';
	import type { PublicAPIPermission } from '$lib/public-api-permission';
	import { userFacingFailure } from '$lib/user-facing-failure';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import { onMount } from 'svelte';
	import { toast } from 'svelte-sonner';
	import PersonalAccessTokenDialog from './personal-access-token-dialog.svelte';
	import SettingsBlock from './settings-block.svelte';
	import SettingsNote from './settings-note.svelte';
	import { personalAccessTokensRead } from './settings-reads';
	import SettingsRow from './settings-row.svelte';
	import { companySettingsText } from './text';

	const text = createPageText(companySettingsText);

	const keys = $derived(personalAccessTokensRead.value ?? []);
	let loadError = $state('');
	let forgettingName = $state('');
	let issuedKey = $state('');
	let isIssuingOpen = $state(false);

	const callExample = $derived(`${page.url.origin}/api/member/me`);

	const permissionLabels = $derived<Record<PublicAPIPermission, string>>({
		read: text.personalAccessTokenReads,
		write: text.personalAccessTokenWrites,
		delete: text.personalAccessTokenDeletes
	});

	function withDate(template: string, moment: string): string {
		return template.replace('{date}', new Date(moment).toLocaleDateString());
	}

	function lifetimeOf(key: PersonalAccessToken): string {
		if (Date.parse(key.expiresAt) <= Date.now()) return text.personalAccessTokenExpired;
		const usage = key.lastUsedAt ? withDate(text.lastUsedOn, key.lastUsedAt) : text.neverUsed;
		return `${withDate(text.personalAccessTokenExpiresOn, key.expiresAt)} · ${usage}`;
	}

	async function load(isAfterChange = false) {
		loadError = '';
		try {
			await (isAfterChange ? personalAccessTokensRead.refresh() : personalAccessTokensRead.read());
		} catch (error) {
			loadError = userFacingFailure('the personal access tokens could not be loaded', error, { failed: text.personalAccessTokensLoadFailed });
		}
	}

	async function showIssued(token: string) {
		issuedKey = token;
		await load(true);
	}

	async function forget(name: string) {
		forgettingName = name;
		try {
			await forgetPersonalAccessToken(name);
			toast.success(text.personalAccessTokenRevoked);
			await load(true);
		} catch (error) {
			toast.error(userFacingFailure('settings personal access tokens request failed', error, { failed: text.personalAccessTokenFailed }));
		} finally {
			forgettingName = '';
		}
	}

	onMount(load);
</script>

{#if loadError}<PageNotice icon={TriangleAlertIcon} title={loadError} />{/if}

<SettingsBlock title={text.personalAccessTokens} description={text.personalAccessTokensDescription}>
	{#snippet actions()}
		<Button variant="outline" onclick={() => (isIssuingOpen = true)}><PlusIcon />{text.issuePersonalAccessToken}</Button>
	{/snippet}
	{#if issuedKey}
		<SettingsRow title={text.personalAccessTokenShownOnce}>
			{#snippet below()}
				<div class="grid gap-2">
					<div class="flex items-center gap-2">
						<code class="min-w-0 flex-1 overflow-x-auto rounded-md bg-muted px-3 py-2 font-mono text-xs">{issuedKey}</code>
						<CopyButton text={issuedKey} />
					</div>
					<p class="text-[13px] leading-4.5 text-muted-foreground">{text.personalAccessTokenHowToUse}</p>
					<code class="overflow-x-auto rounded-md bg-muted px-3 py-2 font-mono text-xs">
						curl {callExample} --header "Authorization: Bearer {issuedKey}"
					</code>
				</div>
			{/snippet}
		</SettingsRow>
	{/if}
	{#if personalAccessTokensRead.value === undefined}
		{#if loadError}<SettingsNote>{text.personalAccessTokensLoadFailed}</SettingsNote>
		{:else}<SettingsRow title={text.personalAccessTokens} isPending />{/if}
	{:else if keys.length === 0}
		<SettingsNote>{text.noPersonalAccessTokens}</SettingsNote>
	{/if}
	{#each keys as key (key.name)}
		<SettingsRow title={key.name} description="{permissionLabels[key.permission]} · {lifetimeOf(key)}">
			{#snippet control()}
				<Button
					variant="ghost"
					size="sm"
					aria-label={text.revokeNamedPersonalAccessToken.replace('{name}', key.name)}
					onclick={() => forget(key.name)}
					disabled={forgettingName === key.name}
				>
					{text.revokePersonalAccessToken}
				</Button>
			{/snippet}
		</SettingsRow>
	{/each}
</SettingsBlock>
<PersonalAccessTokenDialog bind:open={isIssuingOpen} {permissionLabels} onIssued={showIssued} />
