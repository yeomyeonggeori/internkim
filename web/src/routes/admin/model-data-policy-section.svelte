<script lang="ts">
	import PageNotice from '$lib/components/page-notice.svelte';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { Switch } from '$lib/components/ui/switch';
	import { companyModelDataPolicy, saveCompanySettings } from '$lib/company/company-settings';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import type { ModelDataPolicy } from '$lib/model-data-policy';
	import { userFacingFailure } from '$lib/user-facing-failure';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import { onMount } from 'svelte';
	import { toast } from 'svelte-sonner';
	import SettingsBlock from '../settings/settings-block.svelte';
	import SettingsNote from '../settings/settings-note.svelte';
	import SettingsRow from '../settings/settings-row.svelte';

	const text = createPageText({
		ko: {
			title: 'AI 업체의 데이터 처리',
			description: '받은 내용을 모델 학습에 쓰는 업체로는 보내지 않습니다.',
			zeroDataRetention: '데이터 미보관',
			zeroDataRetentionDescription: '받은 내용을 저장하지 않는 업체로만 보냅니다. 켜면 쓸 수 있는 모델이 줄어듭니다.',
			saved: '저장했습니다.',
			loadFailed: '설정을 불러오지 못했습니다.',
			saveFailed: '설정을 저장하지 못했습니다.'
		},
		en: {
			title: 'How AI providers handle data',
			description: 'Requests never go to providers that train models on what they receive.',
			zeroDataRetention: 'Zero data retention',
			zeroDataRetentionDescription: 'Send requests only to providers that keep nothing they receive. Fewer models can answer when this is on.',
			saved: 'Saved.',
			loadFailed: 'Could not load the setting.',
			saveFailed: 'Could not save the setting.'
		}
	});

	const fieldID = $props.id();
	let policy = $state<ModelDataPolicy>();
	let loadError = $state('');
	let isSaving = $state(false);

	function failureOf(error: unknown, failed: string): string {
		return userFacingFailure('admin model data policy section request failed', error, { failed });
	}

	async function load(): Promise<void> {
		try {
			policy = await companyModelDataPolicy();
		} catch (error) {
			loadError = failureOf(error, text.loadFailed);
		}
	}

	async function save(wanted: ModelDataPolicy): Promise<void> {
		const previous = policy;
		policy = wanted;
		isSaving = true;
		try {
			const saved = await saveCompanySettings(wanted);
			policy = { zeroDataRetention: saved.zeroDataRetention };
			toast.success(text.saved);
		} catch (error) {
			policy = previous;
			toast.error(failureOf(error, text.saveFailed));
		} finally {
			isSaving = false;
		}
	}

	onMount(load);
</script>

{#if loadError}<PageNotice icon={TriangleAlertIcon} title={loadError} />{/if}

<SettingsBlock title={text.title} description={text.description}>
	{#if loadError}
		<SettingsNote>{loadError}</SettingsNote>
	{:else}
		<SettingsRow title={text.zeroDataRetention} labelFor="zero-retention-{fieldID}" description={text.zeroDataRetentionDescription}>
			{#snippet control()}
				{#if policy}
					<Switch
						id="zero-retention-{fieldID}"
						bind:checked={() => policy?.zeroDataRetention ?? false, (zeroDataRetention) => void save({ zeroDataRetention })}
						disabled={isSaving}
					/>
				{:else}
					<p role="status" aria-busy="true" aria-label={text.title} class="sr-only"></p>
					<Skeleton aria-hidden="true" class="h-[18.4px] w-8 rounded-full" />
				{/if}
			{/snippet}
		</SettingsRow>
	{/if}
</SettingsBlock>
