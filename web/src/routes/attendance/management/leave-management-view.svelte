<script lang="ts">
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import NoticeStrip from '$lib/components/notice-strip.svelte';
	import PageNotice from '$lib/components/page-notice.svelte';
	import RefreshButton from '$lib/components/refresh-button.svelte';
	import * as AlertDialog from '$lib/components/ui/alert-dialog';
	import { Badge } from '$lib/components/ui/badge';
	import { Button, buttonVariants } from '$lib/components/ui/button';
	import * as Card from '$lib/components/ui/card';
	import * as Empty from '$lib/components/ui/empty';
	import { Input } from '$lib/components/ui/input';
	import PersonAvatar from '$lib/components/person-avatar.svelte';
	import * as Table from '$lib/components/ui/table';
	import * as Sheet from '$lib/components/ui/sheet';
	import { MediaQuery } from 'svelte/reactivity';
	import { localizedLeaveTypeName } from '$lib/i18n/leave-type-name';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { displayPersonName } from '$lib/person-name.svelte';
	import { milliDaysValue } from '../leave/leave-history-model';
	import { attendanceText } from '../text';
	import LeaveAdjustmentDialog from './leave-adjustment-dialog.svelte';
	import { getLeaveManagementState } from './leave-management-state.svelte';
	import LeaveDaysCorrectionDialog from './leave-days-correction-dialog.svelte';
	import LeaveTimeCorrectionDialog from './leave-time-correction-dialog.svelte';
	import PastLeaveDialog from './past-leave-dialog.svelte';
	import AttendancePending from '../attendance-pending.svelte';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import UnknownPerson from '../shared/unknown-person.svelte';
	import type { ListedLeaveEmployee } from './leave-management-types';

	const unknownRows = [0, 1, 2];

	const text = createPageText(attendanceText);
	const management = getLeaveManagementState();
	let search = $state('');
	const isMobile = new MediaQuery('(max-width: 639px)');
	let showsEmployeeDetail = $state(false);
	let requestedEmployeeEmail = $state('');
	const isRetryingEmployee = $derived(isMobile.current && management.payload?.detail?.employee.email !== requestedEmployeeEmail);
	const balanceTrackingMode = $derived(management.payload?.balanceTrackingMode ?? management.arrived.balanceTrackingMode);
	const isUnlimited = $derived(balanceTrackingMode === 'unlimited');
	const employees = $derived<ListedLeaveEmployee[]>(management.payload?.employees ?? management.arrived.employees ?? []);
	const areEmployeesPending = $derived(!management.payload && !management.arrived.employees);
	const selectedEmployee = $derived(employees.find((employee) => employee.email === management.selectedEmployeeEmail));
	const filteredEmployees = $derived(
		employees.filter((employee) => {
			const query = search.trim().toLowerCase();
			return (
				!query ||
				employee.displayName.toLowerCase().includes(query) ||
				employee.email.toLowerCase().includes(query)
			);
		})
	);

	function dayValue(value: number): string {
		return `${milliDaysValue(value)}${text.management.dayUnit}`;
	}

	function requestStatus(status: string): string {
		if (status === 'pending') return text.management.pending;
		if (status === 'approved') return text.management.approved;
		if (status === 'rejected') return text.management.rejected;
		if (status === 'cancelled') return text.management.cancelled;
		return text.management.needsChanges;
	}

	function selectFromName(event: MouseEvent, employeeEmail: string): void {
		event.stopPropagation();
		void management.selectEmployee(employeeEmail);
	}

	function openMobileEmployee(employeeEmail: string): void {
		requestedEmployeeEmail = employeeEmail;
		showsEmployeeDetail = true;
		void management.selectEmployee(employeeEmail);
	}

	function leaveTypeName(id: string, name: string): string {
		return localizedLeaveTypeName(id, name, currentLocale.value);
	}
</script>

{#snippet dayCount(value: number | undefined)}
	{#if value === undefined}<Skeleton class="my-0.75 ml-auto h-3.5 w-6 max-sm:ml-0" aria-hidden="true" />{:else}{dayValue(value)}{/if}
{/snippet}

{#snippet managementActions()}
	<div class="flex flex-wrap gap-2">
		{#if !showsEmployeeDetail || (!management.isLoading && !management.errorMessage && management.payload?.detail?.employee.email === requestedEmployeeEmail)}
			{#if balanceTrackingMode === 'managed'}<LeaveAdjustmentDialog />{/if}
			<PastLeaveDialog />
		{/if}
		<RefreshButton variant="ghost" size="icon" label={text.management.refresh}
			refresh={() => management.load(showsEmployeeDetail ? requestedEmployeeEmail : management.selectedEmployeeEmail)}
			disabled={management.isLoading} data-testid="leave-management-refresh" />
	</div>
{/snippet}

<section class="mx-auto min-h-0 w-full max-w-7xl space-y-5" data-testid="leave-management-view">
	<header class="flex flex-wrap items-start justify-between gap-4">
		<div>
			<h1 class="text-2xl font-semibold tracking-tight">{text.management.title}</h1>
			{#if balanceTrackingMode || management.errorMessage}
				<p class="mt-1 text-sm text-muted-foreground">
					{isUnlimited
						? text.management.unlimitedDescription
						: text.management.description}
				</p>
			{:else}
				<div class="mt-1 flex h-5 items-center" aria-hidden="true"><Skeleton class="h-3.5 w-72 max-w-full" /></div>
			{/if}
		</div>
		{#if !isMobile.current || !showsEmployeeDetail || management.errorMessage}{@render managementActions()}{/if}
	</header>

	{#if management.errorMessage && !(isMobile.current && showsEmployeeDetail)}
		<PageNotice icon={TriangleAlertIcon} title={management.errorMessage} />
	{/if}

	{#if !management.errorMessage || management.payload}<div class="grid min-h-0 gap-5 xl:grid-cols-[minmax(28rem,1fr)_minmax(30rem,1.2fr)]" aria-busy={management.isLoading}>
		<Card.Root class="min-h-0">
			<Card.Header class="gap-3">
				<div>
					<Card.Title>{text.management.employeeList}</Card.Title>
					<Card.Description>{text.management.employeeListDescription}</Card.Description>
				</div>
				<Input bind:value={search} aria-label={text.management.searchPlaceholder} placeholder={text.management.searchPlaceholder} />
			</Card.Header>
			<Card.Content class="min-h-0 max-h-[65dvh] overflow-auto">
				{#if !management.payload}<AttendancePending />{/if}
				{#if filteredEmployees.length === 0 && !areEmployeesPending}
					{#if !management.errorMessage}
						<Empty.Root>
							<Empty.Header><Empty.Title>{search.trim() && employees.length ? text.management.noMatchingEmployees : text.management.noEmployees}</Empty.Title></Empty.Header>
							{#if search.trim()}
								<Empty.Content><Button variant="outline" size="sm" onclick={() => search = ''}>{text.clearFilters}</Button></Empty.Content>
							{/if}
						</Empty.Root>
					{/if}
				{:else if isMobile.current}
					<ul class="divide-y">
						{#if areEmployeesPending}
							{#each unknownRows as row (row)}
								<li class="grid min-w-0 gap-3 py-3" aria-hidden="true">
									<div class="flex min-h-11 items-center"><UnknownPerson class="gap-1.5" avatarClass="size-10" /></div>
									<dl class="grid grid-cols-2 gap-2 text-sm">
										{#each isUnlimited ? [text.management.used, text.management.pending] : [text.management.available, text.management.used, text.management.pending] as label (label)}
											<div><dt class="text-xs text-muted-foreground">{label}</dt><dd>{@render dayCount(undefined)}</dd></div>
										{/each}
									</dl>
								</li>
							{/each}
						{/if}
						{#each filteredEmployees as employee (employee.email)}
							<li class="grid min-w-0 gap-3 py-3" data-testid="leave-management-employee-row">
								<Button variant="ghost" class="h-auto min-h-11 w-full min-w-0 justify-start whitespace-normal px-0 text-left" onclick={() => openMobileEmployee(employee.email)}>
									<PersonAvatar name={displayPersonName(employee.displayName)} email={employee.email} class="size-10 shrink-0" />
									<span class="min-w-0"><span class="block break-words font-medium">{displayPersonName(employee.displayName)}</span><span class="block break-all text-xs text-muted-foreground">{employee.email}</span></span>
								</Button>
								<dl class="grid grid-cols-2 gap-2 text-sm">
									{#if !isUnlimited}<div><dt class="text-xs text-muted-foreground">{text.management.available}</dt><dd class="font-medium tabular-nums">{@render dayCount(employee.availableMilliDays)}</dd></div>{/if}
									<div><dt class="text-xs text-muted-foreground">{text.management.used}</dt><dd class="tabular-nums">{@render dayCount(employee.usedMilliDays)}</dd></div>
									<div><dt class="text-xs text-muted-foreground">{text.management.pending}</dt><dd class="tabular-nums">{@render dayCount(employee.reservedMilliDays)}</dd></div>

								</dl>
							</li>
						{/each}
					</ul>
				{:else}
				<Table.Root>
					<Table.Header>
						<Table.Row>
							<Table.Head>{text.management.employee}</Table.Head>

							<Table.Head class="text-right">{text.management.used}</Table.Head>
							<Table.Head class="text-right">{text.management.pending}</Table.Head>
							{#if !isUnlimited}
								<Table.Head class="text-right">{text.management.available}</Table.Head>
							{/if}
						</Table.Row>
					</Table.Header>
					<Table.Body>
						{#if areEmployeesPending}
							{#each unknownRows as row (row)}
								<Table.Row aria-hidden="true">
									<Table.Cell><UnknownPerson class="gap-2" /></Table.Cell>
									<Table.Cell class="text-right">{@render dayCount(undefined)}</Table.Cell>
									<Table.Cell class="text-right">{@render dayCount(undefined)}</Table.Cell>
									{#if !isUnlimited}<Table.Cell class="text-right">{@render dayCount(undefined)}</Table.Cell>{/if}
								</Table.Row>
							{/each}
						{/if}
						{#each filteredEmployees as employee (employee.email)}
							{@const isSelected = management.selectedEmployeeEmail === employee.email}
								<Table.Row
									data-testid="leave-management-employee-row"
								data-state={isSelected ? 'selected' : undefined}
								class={`cursor-pointer ${isSelected ? 'bg-primary/10' : ''}`}
								onclick={() => management.selectEmployee(employee.email)}
							>
								<Table.Cell>
									<button
										type="button"
										class="flex items-center gap-2 text-left"
										onclick={(event) => selectFromName(event, employee.email)}
										aria-current={isSelected ? 'true' : undefined}
									>
										<PersonAvatar
											name={displayPersonName(employee.displayName)}
											email={employee.email}
											seed={employee.email || employee.displayName}
											class="size-8 shrink-0"
										/>
										<span class="grid">
											<span class="font-medium">{displayPersonName(employee.displayName)}</span>
											<span class="text-xs text-muted-foreground">{employee.email}</span>
										</span>
									</button>
								</Table.Cell>

								<Table.Cell class="text-right tabular-nums">
									{@render dayCount(employee.usedMilliDays)}
								</Table.Cell>
								<Table.Cell class="text-right tabular-nums">
									{@render dayCount(employee.reservedMilliDays)}
								</Table.Cell>
								{#if !isUnlimited}
									<Table.Cell class="text-right font-medium tabular-nums">
										{@render dayCount(employee.availableMilliDays)}
									</Table.Cell>
								{/if}
							</Table.Row>
						{/each}
					</Table.Body>
				</Table.Root>
				{/if}
			</Card.Content>
		</Card.Root>

		{#snippet employeeDetails()}
		<div class="min-w-0 space-y-5">
			{#if management.errorMessage && isRetryingEmployee}
			{:else if isMobile.current && management.selectedEmployeeEmail !== requestedEmployeeEmail}
				<Empty.Root><Empty.Header><Empty.Description>{text.management.selectEmployeePrompt}</Empty.Description></Empty.Header></Empty.Root>
			{:else if selectedEmployee && (management.payload?.detail || management.isLoading)}
				{@const requests = management.payload?.detail?.requests ?? management.arrived.requests}
				<Card.Root>
					<Card.Header
						class="flex-row items-center gap-3"
						data-testid="leave-management-employee-detail-header"
					>
						<PersonAvatar
											name={displayPersonName(selectedEmployee.displayName)}
							email={selectedEmployee.email}
							seed={selectedEmployee.email || selectedEmployee.displayName}
							class="size-10 shrink-0"
						/>
						<div class="min-w-0">
										<Card.Title>{displayPersonName(selectedEmployee.displayName)}</Card.Title>
							<Card.Description>{selectedEmployee.email}</Card.Description>
						</div>
					</Card.Header>
					<Card.Content class="grid gap-3 sm:grid-cols-2">
						{#if !selectedEmployee.balances}
							<div class="rounded-lg border p-4" aria-hidden="true">
								<div class="flex items-center justify-between gap-2"><Skeleton class="my-0.75 h-3.5 w-10" /><Skeleton class="h-5 w-16" /></div>
								<div class="mt-3 grid grid-cols-2 gap-2">
									<Skeleton class="my-0.5 h-3 w-14" />
									<Skeleton class="my-0.5 h-3 w-12" />
									<Skeleton class="my-0.5 h-3 w-12" />
								</div>
							</div>
						{/if}
						{#each selectedEmployee.balances ?? [] as balance (balance.leaveTypeID)}
							<div class="rounded-lg border p-4">
								<div class="flex items-center justify-between gap-2">
									<p class="font-medium">
										{leaveTypeName(balance.leaveTypeID, balance.leaveTypeName)}
									</p>
									<Badge variant="secondary">
										{isUnlimited
											? `${text.management.used} ${dayValue(balance.usedMilliDays)}`
											: `${text.management.available} ${dayValue(balance.availableMilliDays)}`}
									</Badge>
								</div>
								<div class="mt-3 grid grid-cols-2 gap-2 text-xs text-muted-foreground">
									{#if !isUnlimited}
										<span>{text.management.granted} {dayValue(balance.grantedMilliDays)}</span>
										<span>{text.management.used} {dayValue(balance.usedMilliDays)}</span>
									{/if}
									<span>{text.management.pending} {dayValue(balance.reservedMilliDays)}</span>
								</div>
								{#if !isUnlimited && balance.nextExpiryDate}
									<p class="mt-2 text-xs text-muted-foreground">
										{text.management.expiryTemplate
											.replace('{date}', balance.nextExpiryDate)
											.replace('{amount}', dayValue(balance.nextExpiryMilliDays))}
									</p>
								{/if}
							</div>
						{/each}
					</Card.Content>
				</Card.Root>

				<Card.Root>
					<Card.Header>
						<Card.Title>{text.management.requestHistory}</Card.Title>
					</Card.Header>
					<Card.Content class="space-y-3">
						{#each requests ?? [] as request (request.id)}
							<div
								class="flex flex-wrap items-start justify-between gap-3 border-b pb-3 last:border-0 last:pb-0"
								data-managed-leave-request={request.id}
							>
								<div>
									<div class="flex items-center gap-2">
										<p class="font-medium">
											{leaveTypeName(request.leaveTypeID, request.leaveTypeName)}
										</p>
										<Badge variant="secondary">{requestStatus(request.status)}</Badge>
									</div>
									<p class="mt-1 text-xs text-muted-foreground">
										{request.startDate}{request.endDate ? ` – ${request.endDate}` : ''}
										{#if request.startTime} · {request.startTime}{request.endTime ? `–${request.endTime}` : ''}{/if}
									</p>
								</div>
								<div class="flex items-center gap-2">
									<p class="font-medium tabular-nums">{dayValue(request.deductionMilliDays)}</p>
									{#if request.status === 'approved' && request.unit !== 'fullDay'}
										<LeaveTimeCorrectionDialog {request} />
									{/if}
									{#if request.status === 'approved' && request.unit === 'fullDay'}
										<LeaveDaysCorrectionDialog {request} />
									{/if}
									{#if request.status === 'approved'}
										<AlertDialog.Root>
											<AlertDialog.Trigger
												class={buttonVariants({ variant: 'outline', size: 'sm' })}
												disabled={management.isMutating}
											>
												{text.management.cancelApprovedAction}
											</AlertDialog.Trigger>
											<AlertDialog.Content data-testid="leave-management-cancel-dialog">
												<AlertDialog.Header>
													<AlertDialog.Title>
														{text.management.cancelApprovedTitle}
													</AlertDialog.Title>
													<AlertDialog.Description>
														{text.management.cancelApprovedDescription}
													</AlertDialog.Description>
												</AlertDialog.Header>
												<AlertDialog.Footer>
													<AlertDialog.Cancel>{text.cancel}</AlertDialog.Cancel>
													<AlertDialog.Action
														onclick={() => void management.cancelRequest(request.id)}
													>
														{text.management.cancelApprovedConfirmAction}
													</AlertDialog.Action>
												</AlertDialog.Footer>
											</AlertDialog.Content>
										</AlertDialog.Root>
									{/if}
								</div>
							</div>
						{:else}
							{#if !requests}
								<AttendancePending />
								<div class="flex items-start justify-between gap-3" aria-hidden="true">
									<div class="grid gap-1">
										<div class="flex items-center gap-2"><Skeleton class="my-0.75 h-3.5 w-10" /><Skeleton class="h-5 w-12" /></div>
										<Skeleton class="my-0.5 h-3 w-36" />
									</div>
									<Skeleton class="my-0.75 h-3.5 w-6" />
								</div>
							{:else if !management.errorMessage}
								<Empty.Root><Empty.Header><Empty.Title>{text.management.noRequests}</Empty.Title></Empty.Header></Empty.Root>
							{/if}
						{/each}
					</Card.Content>
				</Card.Root>
			{:else}
				{#if !management.errorMessage}
					<Empty.Root class="border"><Empty.Header><Empty.Description>{text.management.selectEmployeePrompt}</Empty.Description></Empty.Header></Empty.Root>
				{/if}
			{/if}
		</div>
		{/snippet}
		{#if isMobile.current}
			<Sheet.Root bind:open={showsEmployeeDetail}>
				<Sheet.Content side="right" class="w-full gap-0 p-0">
					<Sheet.Header class="border-b p-3 pr-14 text-left"><Sheet.Title>{text.management.title}</Sheet.Title><Sheet.Description class="break-all">{requestedEmployeeEmail}</Sheet.Description>{@render managementActions()}</Sheet.Header>
					{#if management.errorMessage}
						<NoticeStrip icon={TriangleAlertIcon} title={management.errorMessage} action={{ run: () => management.selectEmployee(requestedEmployeeEmail) }} />
					{/if}
					<div class="min-h-0 flex-1 overflow-y-auto px-3 pt-3 pb-[max(1rem,var(--app-safe-bottom))]">{@render employeeDetails()}</div>
				</Sheet.Content>
			</Sheet.Root>
		{:else}{@render employeeDetails()}{/if}
	</div>{/if}
</section>
