<script lang="ts">
	import { Button } from '$lib/components/ui/button';
	import { Separator } from '$lib/components/ui/separator';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import SvelteMarkdown from '@humanspeak/svelte-markdown';
	import CheckIcon from '@lucide/svelte/icons/check';
	import XIcon from '@lucide/svelte/icons/x';
	import { decideApproval, type ApprovalDecision, type ApprovalOutcome, type PendingApproval } from './runs-api';
	import type { TasksText } from './text';
	import { feelHaptic } from '$lib/native-shell/haptics';

	type Props = {
		approval: PendingApproval;
		text: TasksText;
		canDecide: boolean;
		isAwaitingQuestion?: boolean;
		onDecided: (outcome: ApprovalOutcome) => void;
	};

	let { approval, text, canDecide, isAwaitingQuestion = false, onDecided }: Props = $props();

	let decidingWith = $state<ApprovalDecision | undefined>(undefined);
	let decisionError = $state('');

	const decisionButtons: { decision: ApprovalDecision; label: string; icon: typeof CheckIcon; variant: 'default' | 'outline' }[] = $derived([
		{ decision: 'approve', label: text.approveOnce, icon: CheckIcon, variant: 'default' },
		{ decision: 'reject', label: text.rejectApproval, icon: XIcon, variant: 'outline' }
	]);

	async function decide(decision: ApprovalDecision) {
		if (decidingWith) return;
		decidingWith = decision;
		decisionError = '';
		try {
			const outcome = await decideApproval(approval.taskRun.taskRunID, decision);
			feelHaptic('success');
			onDecided(outcome);
		} catch {
			decisionError = text.approvalDecisionError;
		} finally {
			decidingWith = undefined;
		}
	}
</script>

<div class="flex flex-col gap-3">
	<span class="text-xs text-muted-foreground">{text.approvalQuestionLabel}</span>
	{#if isAwaitingQuestion}
		<div role="status" aria-label={text.approvalQuestionLabel} aria-busy="true" class="flex h-[1lh] items-center text-sm"><Skeleton aria-hidden="true" class="h-4 w-1/2" /></div>
	{:else}
		<div class="prose prose-sm dark:prose-invert min-h-[1lh] max-w-none text-sm [&>:first-child]:mt-0 [&>:last-child]:mb-0">
			<SvelteMarkdown source={approval.question === undefined ? '' : approval.question || text.approvalQuestionMissing} options={{ breaks: true, gfm: true }} />
		</div>
	{/if}
	<Separator />
	<div class="flex flex-wrap gap-2">
		{#each decisionButtons as decisionButton (decisionButton.decision)}
			{@const DecisionIcon = decisionButton.icon}
			<Button
				variant={decisionButton.variant}
				size="sm"
				disabled={!canDecide || decidingWith !== undefined}
				onclick={() => decide(decisionButton.decision)}
			>
				<DecisionIcon data-icon="inline-start" />
				{decisionButton.label}
			</Button>
		{/each}
	</div>
	{#if decisionError}
		<p class="text-sm text-destructive">{decisionError}</p>
	{/if}
</div>
