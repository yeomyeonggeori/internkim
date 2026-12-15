<script lang="ts">
	import { onMount } from 'svelte';
	import { toast } from 'svelte-sonner';
	import * as Card from '$lib/components/ui/card';
	import * as Field from '$lib/components/ui/field';
	import { Switch } from '$lib/components/ui/switch';
	import { companyModelDataPolicy, saveCompanySettings } from '$lib/company/company-settings';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import type { ModelDataPolicy } from '$lib/model-data-policy';
	import PendingRow from '../settings/pending-row.svelte';
	import { apiErrorMessage } from './admin-api';

	const text = createPageText({
		ko: {
			title: 'AI 업체의 데이터 처리',
			description: '개인정보처리방침에 적힌 AI 처리 업체 가운데 어떤 곳으로 보낼지 정합니다.',
			refusesTraining: '학습 거부',
			refusesTrainingDescription: '받은 내용을 모델 학습에 쓰지 않는 업체로만 보냅니다.',
			zeroDataRetention: '데이터 미보관',
			zeroDataRetentionDescription: '받은 내용을 저장하지 않는 업체로만 보냅니다. 켜면 쓸 수 있는 모델이 줄어듭니다.',
			saved: '저장했습니다.',
			loadFailed: '설정을 불러오지 못했습니다.',
			saveFailed: '설정을 저장하지 못했습니다.'
		},
		en: {
			title: 'How AI providers handle data',
			description: 'Which of the AI processors the privacy policy names a request may go to.',
			refusesTraining: 'Refuse training',
			refusesTrainingDescription: 'Send requests only to providers that do not train models on what they receive.',
			zeroDataRetention: 'Zero data retention',
			zeroDataRetentionDescription: 'Send requests only to providers that keep nothing they receive. Fewer models can answer when this is on.',
			saved: 'Saved.',
			loadFailed: 'Could not load the setting.',
			saveFailed: 'Could not save the setting.'
		}
	});

	let policy = $state<ModelDataPolicy | null>(null);
	let loadError = $state('');
	let isSaving = $state(false);

	onMount(async () => {
		try {
			policy = await companyModelDataPolicy();
		} catch (error) {
			loadError = apiErrorMessage(error, text.loadFailed);
		}
	});

	async function save(change: Partial<ModelDataPolicy>): Promise<void> {
		if (!policy) return;
		const previous = policy;
		policy = { ...policy, ...change };
		isSaving = true;
		try {
			const saved = await saveCompanySettings(change);
			policy = { refusesTraining: saved.refusesTraining, zeroDataRetention: saved.zeroDataRetention };
			toast.success(text.saved);
		} catch (error) {
			policy = previous;
			toast.error(apiErrorMessage(error, text.saveFailed));
		} finally {
			isSaving = false;
		}
	}
</script>

<Card.Root data-testid="model-data-policy-section">
	<Card.Header>
		<Card.Title>{text.title}</Card.Title>
		<Card.Description>{text.description}</Card.Description>
	</Card.Header>
	<Card.Content>
		{#if loadError}
			<p class="text-sm text-destructive" role="alert">{loadError}</p>
		{:else if !policy}
			<PendingRow label={text.title} class="px-3 py-2" />
		{:else}
			<Field.Group>
				<Field.Field orientation="horizontal">
					<Field.Content>
						<Field.Label for="model-data-refuses-training">{text.refusesTraining}</Field.Label>
						<Field.Description>{text.refusesTrainingDescription}</Field.Description>
					</Field.Content>
					<Switch id="model-data-refuses-training" checked={policy.refusesTraining} onCheckedChange={(checked) => void save({ refusesTraining: checked })} disabled={isSaving} />
				</Field.Field>
				<Field.Field orientation="horizontal">
					<Field.Content>
						<Field.Label for="model-data-zero-retention">{text.zeroDataRetention}</Field.Label>
						<Field.Description>{text.zeroDataRetentionDescription}</Field.Description>
					</Field.Content>
					<Switch id="model-data-zero-retention" checked={policy.zeroDataRetention} onCheckedChange={(checked) => void save({ zeroDataRetention: checked })} disabled={isSaving} />
				</Field.Field>
			</Field.Group>
		{/if}
	</Card.Content>
</Card.Root>
