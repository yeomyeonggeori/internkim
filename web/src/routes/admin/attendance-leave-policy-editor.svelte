<script lang="ts">
	import { tick } from 'svelte';
	import { Badge } from '$lib/components/ui/badge';
	import { Button } from '$lib/components/ui/button';
	import * as Card from '$lib/components/ui/card';
	import * as Field from '$lib/components/ui/field';
	import { Input } from '$lib/components/ui/input';
	import * as Select from '$lib/components/ui/select';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { Switch } from '$lib/components/ui/switch';
	import { localizedLeaveTypeName } from '$lib/i18n/leave-type-name';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import PendingControl from '../settings/pending-control.svelte';
	import LeaveDayCountInput from './leave-day-count-input.svelte';
	import {
		daysFromMilliDays,
		isLeaveBalanceMode,
		isLeaveExpiryMode,
		isLeaveGrantCadence,
		leaveAllowedUnits,
		leaveUnitsWith,
		leaveTypeAccrues,
		leaveTypeWithBalanceMode,
		milliDaysFromDays,
		optionalDaysFromMilliDays,
		optionalMilliDaysFromDays
	} from './attendance-leave-policy-model';
	import type {
		AdminPageText,
		LeaveAllowedUnit,
		LeaveBalanceMode,
		LeaveExpiryMode,
		LeaveGrantCadence,
		LeaveType
	} from './admin-types';

	type Props = {
		draft: LeaveType;
		isPending: boolean;
		text: AdminPageText;
		isLocked: boolean;
		validationAttempted: boolean;
		hasChanges: boolean;
		onChange: (draft: LeaveType) => void;
		onCancel: () => void;
		onRemove: () => void;
		onSave: () => void;
	};

	let {
		draft,
		isPending,
		text,
		isLocked,
		validationAttempted,
		hasChanges,
		onChange,
		onCancel,
		onRemove,
		onSave
	}: Props = $props();
	let scrollViewport = $state<HTMLElement | null>(null);
	let hasScrollOverflow = $state(false);
	let isScrollAtEnd = $state(true);

	const scrollFadeThreshold = 16;

	$effect(() => {
		draft.balanceMode;
		draft.grantCadence;
		draft.expiryMode;
		draft.carryoverEnabled;
		draft.allowedUnits.length;
		tick().then(updateScrollFade);
	});

	function updateScrollFade(): void {
		if (!scrollViewport) {
			hasScrollOverflow = false;
			isScrollAtEnd = true;
			return;
		}
		const overflowAmount = scrollViewport.scrollHeight - scrollViewport.clientHeight;
		const scrollRemaining = overflowAmount - scrollViewport.scrollTop;
		hasScrollOverflow = overflowAmount > scrollFadeThreshold;
		isScrollAtEnd = scrollRemaining <= 2;
	}

	function shouldShowScrollFade(): boolean {
		return hasScrollOverflow && !isScrollAtEnd;
	}

	function update(change: (current: LeaveType) => LeaveType): void {
		onChange(change(draft));
	}

	function setBalanceMode(value: string | undefined): void {
		if (isLeaveBalanceMode(value)) {
			update((current) => leaveTypeWithBalanceMode(current, value));
		}
	}

	function setGrantCadence(value: string | undefined): void {
		if (!isLeaveGrantCadence(value)) return;
		update((current) => ({
			...current,
			grantCadence: value,
			grantAmountMilliDays: value === 'none' ? 0 : current.grantAmountMilliDays
		}));
	}

	function setExpiryMode(value: string | undefined): void {
		if (!isLeaveExpiryMode(value)) return;
		update((current) => ({
			...current,
			expiryMode: value,
			expiryMonths: value === 'monthsAfterGrant' ? current.expiryMonths ?? 12 : undefined
		}));
	}

	function offerAllowedUnit(unit: LeaveAllowedUnit, offered: boolean): void {
		update((current) => ({
			...current,
			allowedUnits: leaveUnitsWith(current.allowedUnits, unit, offered)
		}));
	}

	function balanceModeLabel(value: LeaveBalanceMode): string {
		if (value === 'annual') return text.attendanceSettings.balanceModeAnnual;
		if (value === 'separate') return text.attendanceSettings.balanceModeSeparate;
		return text.attendanceSettings.balanceModeNone;
	}

	function unavailableBalanceModeLabel(value: LeaveBalanceMode): string {
		return `${balanceModeLabel(value)} · ${text.attendanceSettings.balanceModeUnavailable}`;
	}

	function shownBalanceModeLabel(): string {
		return draft.balanceMode === 'separate'
			? unavailableBalanceModeLabel('separate')
			: balanceModeLabel(draft.balanceMode);
	}

	function grantCadenceLabel(value: LeaveGrantCadence): string {
		return text.attendanceSettings.grantCadenceLabels[value];
	}

	function expiryModeLabel(value: LeaveExpiryMode): string {
		return text.attendanceSettings.expiryModeLabels[value];
	}

	function allowedUnitLabel(unit: LeaveAllowedUnit): string {
		if (unit === 'fullDay') return text.attendanceSettings.fullDay;
		if (unit === 'halfDay') return text.attendanceSettings.halfDay;
		return text.attendanceSettings.quarterDay;
	}

	function grantAmountLabel(cadence: LeaveGrantCadence): string {
		return cadence === 'monthly'
			? text.attendanceSettings.monthlyAmount
			: text.attendanceSettings.annualAmount;
	}

	function draftName(): string {
		return localizedLeaveTypeName(draft.id, draft.name, currentLocale.value);
	}
</script>

<svelte:window onresize={updateScrollFade} />

<Card.Root class="min-h-0 lg:h-full">
	<Card.Header>
		<div class="flex items-center gap-2">
			{#if isPending}
				<div aria-hidden="true" class="flex h-5.5 items-center"><Skeleton class="h-4 w-24" /></div>
			{:else}
				<Card.Title>{draftName().trim() || text.attendanceSettings.newLeave}</Card.Title>
			{/if}
			{#if draft.isSystem}
				<Badge variant="secondary">{text.attendanceSettings.systemBadge}</Badge>
			{/if}
		</div>
	</Card.Header>
	<Card.Content class="min-h-0 lg:flex-1">
		<div class="relative h-full min-h-0">
			<div
				bind:this={scrollViewport}
				class="h-full min-h-0 overflow-x-clip overflow-y-auto overscroll-contain pb-8 pr-1 max-sm:pb-0"
				data-testid="leave-policy-editor-scroll"
				onscroll={updateScrollFade}
			>
				<Field.Group>
			<Field.Field data-invalid={validationAttempted && !draft.name.trim()}>
				<Field.Label for="leave-name">{text.attendanceSettings.name}</Field.Label>
				<PendingControl {isPending} line="w-20">
					<Input
						id="leave-name"
						value={draftName()}
						oninput={(event) =>
							update((current) => ({ ...current, name: event.currentTarget.value }))}
						disabled={isPending || isLocked}
						placeholder={text.attendanceSettings.namePlaceholder}
						aria-invalid={validationAttempted && !draft.name.trim()}
					/>
				</PendingControl>
			</Field.Field>

			<Field.Field orientation="horizontal">
				<Field.Content>
					<Field.Label for="leave-paid">{text.attendanceSettings.paid}</Field.Label>
					<Field.Description>{text.attendanceSettings.paidDescription}</Field.Description>
				</Field.Content>
				{#if isPending}
					<Skeleton aria-hidden="true" class="h-[18.4px] w-8 rounded-full" />
				{:else}
					<Switch
						id="leave-paid"
						checked={draft.paid}
						onCheckedChange={(checked) => update((current) => ({ ...current, paid: checked }))}
						disabled={isLocked}
					/>
				{/if}
			</Field.Field>

			<Field.Field>
				<Field.Label for="leave-balance-mode">{text.attendanceSettings.balanceMode}</Field.Label>
				<PendingControl {isPending}>
					<Select.Root
						type="single"
						value={draft.balanceMode}
						onValueChange={setBalanceMode}
						disabled={isPending || isLocked}
					>
						<Select.Trigger id="leave-balance-mode" class="w-full">
							{isPending ? '' : shownBalanceModeLabel()}
						</Select.Trigger>
						<Select.Content>
							<Select.Group>
								<Select.Item value="annual">{text.attendanceSettings.balanceModeAnnual}</Select.Item>
								<Select.Item value="separate" disabled>
									{unavailableBalanceModeLabel('separate')}
								</Select.Item>
								<Select.Item value="none">{text.attendanceSettings.balanceModeNone}</Select.Item>
							</Select.Group>
						</Select.Content>
					</Select.Root>
				</PendingControl>
			</Field.Field>

			{#if draft.balanceMode === 'annual' && draft.id !== 'annual'}
				<p class="text-sm text-muted-foreground">
					{text.attendanceSettings.annualBalanceDescription}
				</p>
			{:else if leaveTypeAccrues(draft)}
				<Field.Field orientation="horizontal">
					<Field.Content>
						<Field.Label for="leave-include-in-summary">
							{text.attendanceSettings.includeInSummary}
						</Field.Label>
						<Field.Description>
							{text.attendanceSettings.includeInSummaryDescription}
						</Field.Description>
					</Field.Content>
					<Switch
						id="leave-include-in-summary"
						checked={draft.includeInSummary}
						onCheckedChange={(checked) =>
							update((current) => ({ ...current, includeInSummary: checked }))}
						disabled={isLocked}
					/>
				</Field.Field>

				<div class="grid gap-4 md:grid-cols-2">
					<Field.Field>
						<Field.Label for="leave-grant-cadence">
							{text.attendanceSettings.grantCadence}
						</Field.Label>
						<Select.Root
							type="single"
							value={draft.grantCadence}
							onValueChange={setGrantCadence}
							disabled={isLocked}
						>
							<Select.Trigger id="leave-grant-cadence">
								{grantCadenceLabel(draft.grantCadence)}
							</Select.Trigger>
							<Select.Content>
								<Select.Group>
									<Select.Item value="annual">{text.attendanceSettings.grantCadenceLabels.annual}</Select.Item>
									<Select.Item value="monthly">{text.attendanceSettings.grantCadenceLabels.monthly}</Select.Item>
									<Select.Item value="none">{text.attendanceSettings.grantCadenceLabels.none}</Select.Item>
								</Select.Group>
							</Select.Content>
						</Select.Root>
					</Field.Field>
					{#if draft.grantCadence !== 'none'}
					<Field.Field>
						<Field.Label for="leave-amount">
							{grantAmountLabel(draft.grantCadence)}
						</Field.Label>
						<LeaveDayCountInput
							id="leave-amount"
							value={daysFromMilliDays(draft.grantAmountMilliDays)}
							step={0.25}
							unit={text.attendanceSettings.dayUnit}
							disabled={isLocked}
							increaseLabel={text.attendanceSettings.increaseDays}
							decreaseLabel={text.attendanceSettings.decreaseDays}
							onChange={(days) =>
								update((current) => ({
									...current,
									grantAmountMilliDays: milliDaysFromDays(days)
								}))}
						/>
					</Field.Field>
					{/if}
				</div>

				<div class="grid gap-4 md:grid-cols-2">
				<Field.Field>
					<Field.Label for="leave-expiry-mode">{text.attendanceSettings.expiryMode}</Field.Label>
					<Select.Root
						type="single"
						value={draft.expiryMode}
						onValueChange={setExpiryMode}
						disabled={isLocked}
					>
						<Select.Trigger id="leave-expiry-mode">
							{expiryModeLabel(draft.expiryMode)}
						</Select.Trigger>
						<Select.Content>
							<Select.Group>
								<Select.Item value="fiscalYearEnd">{text.attendanceSettings.expiryModeLabels.fiscalYearEnd}</Select.Item>
								<Select.Item value="monthsAfterGrant">{text.attendanceSettings.expiryModeLabels.monthsAfterGrant}</Select.Item>
								<Select.Item value="none">{text.attendanceSettings.expiryModeLabels.none}</Select.Item>
							</Select.Group>
						</Select.Content>
					</Select.Root>
				</Field.Field>
				{#if draft.expiryMode === 'monthsAfterGrant'}
					<Field.Field
						data-invalid={validationAttempted &&
							(!draft.expiryMonths || draft.expiryMonths < 1)}
					>
						<Field.Label for="leave-expiry-months">
							{text.attendanceSettings.expiryMonths}
						</Field.Label>
						<Input
							id="leave-expiry-months"
							type="number"
							min="1"
							step="1"
							value={draft.expiryMonths ?? 12}
							oninput={(event) =>
								update((current) => ({
									...current,
									expiryMonths: Math.max(0, Math.round(Number(event.currentTarget.value)))
								}))}
							disabled={isLocked}
							aria-invalid={validationAttempted &&
								(!draft.expiryMonths || draft.expiryMonths < 1)}
						/>
					</Field.Field>
				{/if}
				</div>

				<Field.Field orientation="horizontal">
				<Field.Content>
					<Field.Label for="leave-carryover">{text.attendanceSettings.carryover}</Field.Label>
					<Field.Description>{text.attendanceSettings.carryoverDescription}</Field.Description>
				</Field.Content>
				<Switch
					id="leave-carryover"
					checked={draft.carryoverEnabled}
					onCheckedChange={(checked) =>
						update((current) => ({
							...current,
							carryoverEnabled: checked,
							carryoverLimitMilliDays: checked
								? current.carryoverLimitMilliDays
								: undefined
						}))}
					disabled={isLocked}
				/>
				</Field.Field>

				{#if draft.carryoverEnabled}
				<Field.Field>
					<Field.Label for="leave-carryover-limit">
						{text.attendanceSettings.carryoverLimit}
					</Field.Label>
					<Field.Description>
						{text.attendanceSettings.carryoverLimitDescription}
					</Field.Description>
					<LeaveDayCountInput
						id="leave-carryover-limit"
						value={optionalDaysFromMilliDays(draft.carryoverLimitMilliDays)}
						step={0.25}
						unit={text.attendanceSettings.dayUnit}
						disabled={isLocked}
						increaseLabel={text.attendanceSettings.increaseDays}
						decreaseLabel={text.attendanceSettings.decreaseDays}
						onChange={(days) =>
							update((current) => ({
								...current,
								carryoverLimitMilliDays: optionalMilliDaysFromDays(days)
							}))}
					/>
				</Field.Field>
				{/if}
			{/if}

			{#if !draft.isSystem && !isPending}
				<Field.Field>
					<Field.Label for="leave-usage-limit">{text.attendanceSettings.usageLimit}</Field.Label>
					<Field.Description>{text.attendanceSettings.usageLimitDescription}</Field.Description>
					<LeaveDayCountInput
						id="leave-usage-limit"
						value={optionalDaysFromMilliDays(draft.usageLimitMilliDays)}
						step={0.25}
						unit={text.attendanceSettings.dayUnit}
						disabled={isLocked}
						increaseLabel={text.attendanceSettings.increaseDays}
						decreaseLabel={text.attendanceSettings.decreaseDays}
						onChange={(days) =>
							update((current) => ({
								...current,
								usageLimitMilliDays: optionalMilliDaysFromDays(days)
							}))}
					/>
				</Field.Field>
			{/if}

			{#if draft.isSystem}
			<Field.Set>
				<Field.Legend>{text.attendanceSettings.allowedUnits}</Field.Legend>
				<Field.Description>{text.attendanceSettings.allowedUnitsDescription}</Field.Description>
				<Field.Group>
					{#each leaveAllowedUnits as unit (unit)}
						<Field.Field orientation="horizontal">
							<Field.Content>
								<Field.Label for={`leave-unit-${unit}`}>
									{allowedUnitLabel(unit)}
								</Field.Label>
							</Field.Content>
							<Switch
								id={`leave-unit-${unit}`}
								checked={draft.allowedUnits.includes(unit)}
								onCheckedChange={(offered) => offerAllowedUnit(unit, offered)}
								disabled={isLocked}
								aria-invalid={validationAttempted && draft.allowedUnits.length === 0}
							/>
						</Field.Field>
					{/each}
				</Field.Group>
			</Field.Set>
			{/if}

				</Field.Group>
			</div>
			{#if shouldShowScrollFade()}
				<div
					class="pointer-events-none absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t from-card via-card/75 to-transparent"
					data-testid="leave-policy-editor-scroll-fade"
				></div>
			{/if}
		</div>
	</Card.Content>
	<Card.Footer class="shrink-0 justify-between" data-testid="leave-policy-editor-footer">
		<div class="flex gap-2">
			<Button variant="outline" onclick={onCancel} disabled={isLocked || !hasChanges}>
				{text.attendanceSettings.cancelChanges}
			</Button>
			{#if draft.id}
				<Button variant="destructive" onclick={onRemove} disabled={isLocked}>
					{text.attendanceSettings.remove}
				</Button>
			{/if}
		</div>
		<Button onclick={onSave} disabled={isLocked || !hasChanges}>
			{text.attendanceSettings.save}
		</Button>
	</Card.Footer>
</Card.Root>
