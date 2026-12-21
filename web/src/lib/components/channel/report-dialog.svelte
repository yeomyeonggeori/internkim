<script lang="ts">
	import { Button } from '$lib/components/ui/button/index.js';
	import * as Dialog from '$lib/components/ui/dialog/index.js';
	import * as Field from '$lib/components/ui/field/index.js';
	import * as RadioGroup from '$lib/components/ui/radio-group/index.js';
	import { Textarea } from '$lib/components/ui/textarea/index.js';
	import { channelText } from '$lib/i18n/channel-text';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { reportCommentMaximumLength, reportReasons } from '$lib/messenger/report-and-block-contract';
	import type { ReportFlow } from './report-flow.svelte';

	let { flow }: { flow: ReportFlow } = $props();

	const text = createPageText(channelText);
	const fieldID = $props.id();
	const target = $derived(flow.target);
	const title = $derived(
		target?.reportedKind === 'agent'
			? text.reportAgentAnswerTitle
			: target?.reportedKind === 'member'
				? text.reportMemberTitle.replace('{name}', target.reportedName)
				: text.reportMessageTitle
	);
	const notice = $derived(target?.reportedKind === 'member' ? text.reportMemberNotice : text.reportMessageNotice);

	function submit(event: SubmitEvent): void {
		event.preventDefault();
		void flow.submit();
	}
</script>

<Dialog.Root bind:open={() => flow.isOpen, flow.setOpen}>
	<Dialog.Content class="sm:max-w-md">
		<Dialog.Header>
			<Dialog.Title>{title}</Dialog.Title>
			<Dialog.Description>{notice}</Dialog.Description>
		</Dialog.Header>
		{#if target && target.reportedKind !== 'member'}
			<blockquote class="bg-muted line-clamp-3 rounded-xl px-3 py-2.5 text-sm break-words whitespace-pre-wrap">
				{target.reportedName}: {target.previewText}
			</blockquote>
		{/if}
		<form class="grid gap-5" onsubmit={submit}>
			<Field.Set>
				<Field.Legend class="sr-only">{text.reportReasonLegend}</Field.Legend>
				<RadioGroup.Root value={flow.reason} onValueChange={flow.chooseReason}>
					{#each reportReasons as reason (reason)}
						<Field.Field orientation="horizontal">
							<RadioGroup.Item value={reason} id="{fieldID}-{reason}" />
							<Field.Label for="{fieldID}-{reason}" class="font-normal">{text.reportReasons[reason]}</Field.Label>
						</Field.Field>
					{/each}
				</RadioGroup.Root>
			</Field.Set>
			<Field.Field>
				<Field.Label for="{fieldID}-comment">{text.reportComment}</Field.Label>
				<Textarea id="{fieldID}-comment" bind:value={flow.comment} maxlength={reportCommentMaximumLength} rows={3} />
			</Field.Field>
			<Dialog.Footer>
				<Button type="button" variant="outline" disabled={flow.isSubmitting} onclick={flow.close}>{text.cancel}</Button>
				<Button type="submit" disabled={flow.isSubmitting}>{text.report}</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
