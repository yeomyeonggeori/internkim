<script lang="ts">
	import { onMount, tick } from 'svelte';
	import PageNotice from '$lib/components/page-notice.svelte';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import { userFacingFailure } from '$lib/user-facing-failure';
	import { toast } from 'svelte-sonner';
	import { Badge } from '$lib/components/ui/badge';
	import { Button } from '$lib/components/ui/button';
	import * as Card from '$lib/components/ui/card';
	import * as Field from '$lib/components/ui/field';
	import { Input } from '$lib/components/ui/input';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { Textarea } from '$lib/components/ui/textarea';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { isDefaultNickname, nicknamesWithDefaults } from '$lib/persona/agent-names';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import XIcon from '@lucide/svelte/icons/x';
	import { updateAgentIdentity, type AgentIdentity } from '../settings/persona-api';
	import PendingControl from '../settings/pending-control.svelte';
	import { agentIdentityRead } from '../settings/settings-reads';

	const text = createPageText({
		ko: { title: '이름과 소개', description: '김인턴이 어떤 이름에 대답하고, 무슨 일을 맡고, 자기를 어떻게 소개하는지 정합니다.', name: '이름', mention: '메신저에서는 @{handle}', nicknames: '별명', nicknamesDescription: '기본 별명은 지울 수 없습니다.', addNickname: '별명 추가', nicknamePlaceholder: '새 별명', removeNickname: '{name} 지우기', role: '맡은 일', introduction: '자기소개', save: '저장', saved: '이름과 소개를 저장했습니다.', loadFailed: '이름과 소개를 불러오지 못했습니다.', saveFailed: '이름과 소개를 저장하지 못했습니다.' },
		en: { title: 'Name and introduction', description: 'The names the agent answers to, the work it takes on, and how it introduces itself.', name: 'Name', mention: '@{handle} on the messenger', nicknames: 'Nicknames', nicknamesDescription: 'The default nicknames cannot be removed.', addNickname: 'Add nickname', nicknamePlaceholder: 'New nickname', removeNickname: 'Remove {name}', role: 'Work it takes on', introduction: 'Introduction', save: 'Save', saved: 'Saved the name and introduction.', loadFailed: 'Could not load the name and introduction.', saveFailed: 'Could not save the name and introduction.' }
	});
	const roleMaximumLength = 120;
	const introductionMaximumLength = 400;
	const remembered = agentIdentityRead.value;
	let saved = $state<AgentIdentity | undefined>(remembered);
	let nicknames = $state<string[]>(addedNicknamesOf(remembered));
	let role = $state(remembered?.role ?? '');
	let introduction = $state(remembered?.introduction ?? '');
	let isFresh = $state(false);
	let isSaving = $state(false);
	let loadError = $state('');
	let saveError = $state('');
	let isAddingNickname = $state(false);
	let newNickname = $state('');
	let nicknameInput = $state<HTMLInputElement | null>(null);
	const isDisabled = $derived(!isFresh || isSaving);
	const hasChanges = $derived(saved !== undefined && (nicknames.join('\n') !== addedNicknamesOf(saved).join('\n') || role !== (saved.role ?? '') || introduction !== (saved.introduction ?? '')));

	onMount(async () => {
		try {
			show(await agentIdentityRead.read());
			isFresh = true;
		} catch (error) {
			loadError = userFacingFailure('the agent identity could not be loaded', error, { failed: text.loadFailed });
		}
	});

	function addedNicknamesOf(identity: AgentIdentity | undefined): string[] {
		return nicknamesWithDefaults(identity?.names.slice(1) ?? []);
	}

	function show(identity: AgentIdentity): void {
		saved = identity;
		nicknames = addedNicknamesOf(identity);
		role = identity.role ?? '';
		introduction = identity.introduction ?? '';
	}

	async function openNicknameInput(): Promise<void> {
		isAddingNickname = true;
		await tick();
		nicknameInput?.focus();
	}

	function closeNicknameInput(): void {
		isAddingNickname = false;
		newNickname = '';
	}

	function addNickname(): void {
		nicknames = nicknamesWithDefaults([...nicknames, newNickname]);
		newNickname = '';
	}

	function handleNicknameKey(event: KeyboardEvent): void {
		if (event.isComposing) return;
		if (event.key === 'Enter') {
			event.preventDefault();
			addNickname();
		}
		if (event.key === 'Escape') closeNicknameInput();
	}

	function handleNicknameBlur(): void {
		if (newNickname.trim() === '') closeNicknameInput();
	}

	function removeNickname(nickname: string): void {
		nicknames = nicknames.filter((candidate) => candidate !== nickname);
	}

	async function save(): Promise<void> {
		if (!saved) return;
		isSaving = true;
		saveError = '';
		try {
			const updated = await updateAgentIdentity({ ...saved, names: [saved.names[0], ...nicknamesWithDefaults(nicknames)], role: role.trim(), introduction: introduction.trim() });
			agentIdentityRead.remember(updated);
			show(updated);
			toast.success(text.saved);
		} catch {
			saveError = text.saveFailed;
		} finally {
			isSaving = false;
		}
	}
</script>

{#if loadError}<PageNotice icon={TriangleAlertIcon} title={loadError} />{/if}

<Card.Root>
	<Card.Header><Card.Title>{text.title}</Card.Title><Card.Description>{text.description}</Card.Description></Card.Header>
	<Card.Content class="grid gap-4">
		{#if saved || !loadError}
			<Field.Group>
				{#if !saved}<p role="status" aria-busy="true" aria-label={text.title} class="sr-only"></p>{/if}
				<Field.Field>
					<Field.Label>{text.name}</Field.Label>
					{#if saved}<p class="flex flex-wrap gap-x-2 text-sm"><span class="font-medium">{saved.names[0]}</span>{#if saved.handle}<span class="text-muted-foreground">{text.mention.replace('{handle}', saved.handle)}</span>{/if}</p>
					{:else}<div aria-hidden="true" class="flex h-5 items-center"><Skeleton class="h-3.5 w-44" /></div>{/if}
				</Field.Field>
				<Field.Field>
					<Field.Label>{text.nicknames}</Field.Label>
					<div class="flex flex-wrap items-center gap-2">
						{#each nicknames as nickname (nickname)}
							{#if isDefaultNickname(nickname)}<Badge variant="secondary">{nickname}</Badge>
							{:else}
								<Badge variant="outline" class="gap-1 pr-1">
									{nickname}
									<button type="button" class="rounded-sm text-muted-foreground hover:text-foreground" aria-label={text.removeNickname.replace('{name}', nickname)} disabled={isDisabled} onclick={() => removeNickname(nickname)}><XIcon class="size-3" /></button>
								</Badge>
							{/if}
						{/each}
						{#if !saved}<Skeleton aria-hidden="true" class="h-5 w-14" />{/if}
						{#if isAddingNickname}
							<Input bind:ref={nicknameInput} bind:value={newNickname} class="h-7 w-36" maxlength={64} placeholder={text.nicknamePlaceholder} aria-label={text.addNickname} onkeydown={handleNicknameKey} onblur={handleNicknameBlur} />
						{:else}
							<Button variant="ghost" size="sm" disabled={isDisabled} onclick={openNicknameInput}><PlusIcon data-icon="inline-start" />{text.addNickname}</Button>
						{/if}
					</div>
					<Field.Description>{text.nicknamesDescription}</Field.Description>
				</Field.Field>
				<Field.Field>
					<Field.Label for="identity-role">{text.role}</Field.Label>
					<PendingControl isPending={!saved} line="top-3 w-3/5 translate-y-0">
						<Textarea id="identity-role" bind:value={role} disabled={isDisabled} maxlength={roleMaximumLength} class="min-h-16" />
					</PendingControl>
				</Field.Field>
				<Field.Field>
					<Field.Label for="identity-introduction">{text.introduction}</Field.Label>
					<PendingControl isPending={!saved} line="top-3 w-4/5 translate-y-0">
						<Textarea id="identity-introduction" bind:value={introduction} disabled={isDisabled} maxlength={introductionMaximumLength} class="min-h-24" />
					</PendingControl>
				</Field.Field>
				{#if saveError}<Field.Error>{saveError}</Field.Error>{/if}
			</Field.Group>
		{/if}
	</Card.Content>
	{#if saved || !loadError}<Card.Footer class="justify-end"><Button disabled={!hasChanges || isSaving} onclick={save}>{text.save}</Button></Card.Footer>{/if}
</Card.Root>
