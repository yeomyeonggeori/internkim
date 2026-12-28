<script lang="ts">
	import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
	import ArrowUpIcon from '@lucide/svelte/icons/arrow-up';
	import CalendarIcon from '@lucide/svelte/icons/calendar';
	import CameraIcon from '@lucide/svelte/icons/camera';
	import CheckIcon from '@lucide/svelte/icons/check';
	import FileTextIcon from '@lucide/svelte/icons/file-text';
	import FlameIcon from '@lucide/svelte/icons/flame';
	import HandshakeIcon from '@lucide/svelte/icons/handshake';
	import LaptopIcon from '@lucide/svelte/icons/laptop';
	import LibraryIcon from '@lucide/svelte/icons/library';
	import LoaderCircleIcon from '@lucide/svelte/icons/loader-circle';
	import MailIcon from '@lucide/svelte/icons/mail';
	import MessageCircleIcon from '@lucide/svelte/icons/message-circle';
	import MicIcon from '@lucide/svelte/icons/mic';
	import MonitorIcon from '@lucide/svelte/icons/monitor';
	import MousePointerClickIcon from '@lucide/svelte/icons/mouse-pointer-click';
	import NetworkIcon from '@lucide/svelte/icons/network';
	import PaperclipIcon from '@lucide/svelte/icons/paperclip';
	import SmartphoneIcon from '@lucide/svelte/icons/smartphone';
	import SmileIcon from '@lucide/svelte/icons/smile';
	import SquareCheckBigIcon from '@lucide/svelte/icons/square-check-big';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import type { OnboardingStepId } from './first-run-state';
	import { firstRunMessages, type OnboardingPermissionKey } from './first-run-text';

	let {
		step,
		beat = 0,
		litApps = [],
		isMac = false,
		granted = {},
		pendingPermission = null,
		onGrantPermission
	}: {
		step: OnboardingStepId;
		beat?: number;
		litApps?: readonly string[];
		isMac?: boolean;
		granted?: Partial<Record<OnboardingPermissionKey, boolean>>;
		pendingPermission?: OnboardingPermissionKey | null;
		onGrantPermission?: (key: OnboardingPermissionKey) => void;
	} = $props();

	const text = createPageText(firstRunMessages);

	const permissionOrder = $derived<readonly OnboardingPermissionKey[]>(
		isMac ? ['accessibility', 'screen', 'microphone', 'camera'] : ['microphone', 'camera']
	);

	const menuItems = $derived([
		{ id: 'messenger', label: text.cards.menu.messenger, badge: '3', Icon: MessageCircleIcon },
		{ id: 'task', label: text.cards.menu.task, badge: '', Icon: SquareCheckBigIcon },
		{ id: 'calendar', label: text.cards.menu.calendar, badge: '', Icon: CalendarIcon },
		{ id: 'mail', label: text.cards.menu.mail, badge: '12', Icon: MailIcon },
		{ id: 'attendance', label: text.cards.menu.attendance, badge: '', Icon: FlameIcon },
		{ id: 'people', label: text.cards.menu.people, badge: '', Icon: NetworkIcon },
		{ id: 'crm', label: text.cards.menu.crm, badge: '', Icon: HandshakeIcon },
		{ id: 'dataroom', label: text.cards.menu.dataroom, badge: '', Icon: LibraryIcon }
	]);

	function iconStyleOf(key: OnboardingPermissionKey): string {
		if (key === 'accessibility') return 'bg-sky-500/15 text-sky-600 dark:bg-sky-400/20 dark:text-sky-300';
		if (key === 'screen') return 'bg-indigo-500/15 text-indigo-600 dark:bg-indigo-400/20 dark:text-indigo-300';
		if (key === 'microphone') return 'bg-emerald-500/15 text-emerald-600 dark:bg-emerald-400/20 dark:text-emerald-300';
		return 'bg-amber-500/15 text-amber-600 dark:bg-amber-400/20 dark:text-amber-300';
	}
</script>

{#if step === 'request'}
	<div class="relative flex h-[184px] flex-col gap-2.5 overflow-hidden p-4 md:h-[214px] md:p-5">
		{#if beat >= 1}
			<div class="card-rise flex flex-none flex-col items-end">
				<div class="rounded-xl bg-primary px-3 py-2 text-[13.5px] leading-5 text-primary-foreground md:text-[14.5px]">
					{text.cards.request.userMessage}
				</div>
			</div>
		{/if}

		{#if beat === 2}
			<div class="card-rise flex flex-none items-start gap-2">
				<img
					src="/agent-avatar.webp"
					alt={text.common.assistantName}
					class="size-7 shrink-0 rounded-full object-cover md:size-8"
				/>
				<div class="flex flex-col gap-1.5 rounded-xl bg-muted px-3 py-2 text-[12.5px] text-muted-foreground md:text-[13.5px]">
					{#each text.cards.request.steps as stepLabel, index (stepLabel)}
						<div class="flex items-center gap-2">
							{#if index < 2}
								<CheckIcon class="size-3.5 shrink-0 text-[#0e59b4] dark:text-[#7fb2f0]" />
							{:else}
								<LoaderCircleIcon class="size-3.5 shrink-0 animate-spin text-muted-foreground" />
							{/if}
							<span class="text-foreground/85">{stepLabel}</span>
						</div>
					{/each}
				</div>
			</div>
		{/if}

		{#if beat >= 3}
			<div class="card-rise flex flex-none items-start gap-2">
				<img
					src="/agent-avatar.webp"
					alt={text.common.assistantName}
					class="size-7 shrink-0 rounded-full object-cover md:size-8"
				/>
				<div class="flex min-w-0 flex-col items-start gap-1.5">
					<div class="rounded-xl bg-muted px-3 py-2 text-[13.5px] leading-5 text-foreground md:text-[14.5px]">
						<strong class="font-semibold">{text.cards.request.replyBefore}</strong>{text.cards.request.replyAfter}
					</div>
					<div class="flex items-center gap-2.5 rounded-xl border border-border bg-card px-2.5 py-2 shadow-xs">
						<span class="flex size-8 shrink-0 items-center justify-center rounded-lg bg-[#2563eb] text-[10px] font-bold text-white">
							DOCX
						</span>
						<span class="min-w-0 flex flex-col leading-tight">
							<span class="truncate text-[12.5px] font-semibold text-foreground">{text.cards.request.fileName}</span>
							<span class="text-[11px] text-muted-foreground">{text.cards.request.fileMeta}</span>
						</span>
					</div>
				</div>
			</div>
		{/if}

		{#if beat < 2}
			<div class="absolute inset-x-0 bottom-0 px-3 pb-3">
				<div class="flex h-10 items-center gap-2 rounded-xl border border-border bg-muted/60 px-3 text-[13px] text-muted-foreground">
					<PaperclipIcon class="size-4 shrink-0" />
					<span class="truncate">{text.cards.request.placeholder}</span>
					<div class="ml-auto flex items-center gap-1.5">
						<SmileIcon class="size-4 shrink-0" />
						<span class="flex size-6 items-center justify-center rounded-md bg-primary text-primary-foreground">
							<ArrowUpIcon class="size-3.5" />
						</span>
					</div>
				</div>
			</div>
		{/if}
	</div>
{:else if step === 'menu'}
	<div class="grid grid-flow-col grid-cols-2 grid-rows-4 gap-1 p-2.5 md:gap-1.5 md:p-3.5">
		{#each menuItems as item (item.id)}
			{@const isLit = litApps.includes(item.id)}
			<div
				class={[
					'flex h-[38px] items-center gap-2.5 rounded-lg px-3 text-[14px] transition-colors duration-250 md:h-[44px] md:text-[15px]',
					isLit
						? 'bg-[#e4eefb] font-semibold text-[#0e59b4] dark:bg-[#17335a] dark:text-[#7fb2f0]'
						: 'text-foreground/80'
				]}
				data-app={item.id}
			>
				<item.Icon class="size-[18px] shrink-0" />
				<span class="truncate">{item.label}</span>
				{#if item.badge}
					<span class="ml-auto flex h-[18px] min-w-[18px] items-center justify-center rounded-md bg-[#0e59b4] px-1.5 text-[11px] font-semibold text-white">
						{item.badge}
					</span>
				{/if}
			</div>
		{/each}
	</div>
{:else if step === 'memory'}
	<div class="flex h-[184px] flex-col justify-end gap-2.5 overflow-hidden p-4 md:h-[214px] md:p-5">
		{#if beat < 2}
			<div class="card-rise flex flex-none flex-col gap-2">
				<div class="flex items-center justify-center">
					<span class="rounded-full bg-muted px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground">
						{text.cards.memory.earlierDay}
					</span>
				</div>
				<div class="flex justify-end">
					<div class="rounded-xl bg-primary px-3 py-1.5 text-[13px] text-primary-foreground md:text-[14px]">
						{text.cards.memory.earlierRequest}
					</div>
				</div>
			</div>
		{/if}

		{#if beat >= 1}
			<div class="card-rise flex flex-none justify-end">
				<div class="rounded-xl bg-primary px-3 py-1.5 text-[13px] text-primary-foreground md:text-[14px]">
					{text.cards.memory.request}
				</div>
			</div>
		{/if}

		{#if beat >= 2}
			<div class="card-rise flex flex-none items-start gap-2">
				<img
					src="/agent-avatar.webp"
					alt={text.common.assistantName}
					class="size-7 shrink-0 rounded-full object-cover md:size-8"
				/>
				<div class="min-w-0 flex-1 rounded-xl bg-muted px-3 py-2 text-[13px] leading-snug text-foreground md:text-[14px]">
					<p class="m-0 font-medium">{text.cards.memory.reply}</p>
					<ul class="mt-1.5 mb-0 flex flex-col gap-1 pl-4 text-[12px] text-muted-foreground md:text-[13px]">
						{#each text.cards.memory.bullets as item (item.label)}
							<li>
								<span class="font-medium text-foreground/85">{item.label}</span>: {item.value}
							</li>
						{/each}
					</ul>
				</div>
			</div>
		{/if}
	</div>
{:else if step === 'anywhere'}
	<div class="relative grid grid-cols-2 gap-3 md:gap-4">
		<span
			aria-hidden="true"
			class="pointer-events-none absolute left-1/2 top-[20px] z-10 flex size-[22px] -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-border bg-card text-[#0e59b4] shadow-[0_4px_12px_rgb(3_26_72/0.24)] md:top-[24px] md:size-[26px] dark:text-[#7fb2f0]"
		>
			<ArrowRightIcon class="size-3 md:size-3.5" />
		</span>

		<div class="flex h-[184px] flex-col gap-2 overflow-hidden rounded-2xl bg-card p-2.5 text-foreground shadow-[0_18px_40px_-18px_rgb(3_26_72/0.6)] md:h-[220px] md:gap-2.5 md:p-3.5">
			<div class="flex flex-none items-center gap-1.5 border-b border-border pb-1.5 text-[12px] font-semibold md:pb-2 md:text-[13.5px]">
				<LaptopIcon class="size-3.5 shrink-0 text-muted-foreground md:size-[15px]" />
				<span>{text.cards.anywhere.laptopTitle}</span>
				<span aria-hidden="true" class="ml-auto mr-1 flex gap-[3px]">
					<i class="size-[5px] rounded-full bg-muted-foreground/35"></i>
					<i class="size-[5px] rounded-full bg-muted-foreground/35"></i>
					<i class="size-[5px] rounded-full bg-muted-foreground/35"></i>
				</span>
			</div>
			<div class="flex min-h-0 flex-1 flex-col justify-center gap-2 md:gap-2.5">
				<div class="self-end whitespace-nowrap rounded-[10px] bg-primary px-2.5 py-1.5 text-[12px] leading-tight text-primary-foreground md:px-3 md:text-[13px]">
					{text.cards.anywhere.request}
				</div>
				<div class="flex flex-col gap-1.5 rounded-[10px] bg-muted px-2.5 py-2 text-[11px] leading-snug text-foreground/85 md:gap-2 md:px-3 md:py-2.5 md:text-[12.5px]">
					<div class="flex items-center gap-1.5">
						<CheckIcon class="size-3 shrink-0 text-[#0e59b4] dark:text-[#7fb2f0]" />
						<span>{text.cards.anywhere.stepChecked}</span>
					</div>
					{#if beat === 0}
						<div class="card-fade flex items-center gap-1.5">
							<LoaderCircleIcon class="size-3 shrink-0 animate-spin text-muted-foreground" />
							<span class="text-muted-foreground">{text.cards.anywhere.stepDrafting}</span>
						</div>
					{:else}
						<div class="card-fade flex items-center gap-1.5">
							<CheckIcon class="size-3 shrink-0 text-[#0e59b4] dark:text-[#7fb2f0]" />
							<span>{text.cards.anywhere.stepSent}</span>
						</div>
					{/if}
				</div>
			</div>
		</div>

		<div class="flex h-[184px] flex-col gap-2 overflow-hidden rounded-2xl bg-card p-2.5 text-foreground shadow-[0_18px_40px_-18px_rgb(3_26_72/0.6)] md:h-[220px] md:gap-2.5 md:p-3.5">
			<div class="flex flex-none items-center gap-1.5 border-b border-border pb-1.5 text-[12px] font-semibold md:pb-2 md:text-[13.5px]">
				<SmartphoneIcon class="size-3.5 shrink-0 text-muted-foreground md:size-[15px]" />
				<span>{text.cards.anywhere.phoneTitle}</span>
				<span class="ml-auto text-[11px] font-normal text-muted-foreground md:text-[12px]">
					{text.common.now}
				</span>
			</div>
			<div class="flex min-h-0 flex-1 flex-col justify-center gap-2 md:gap-2.5">
				{#if beat === 0}
					<div class="card-rise flex flex-col gap-2">
						<div class="self-end whitespace-nowrap rounded-[10px] bg-primary px-2.5 py-1.5 text-[12px] leading-tight text-primary-foreground md:px-3 md:text-[13px]">
							{text.cards.anywhere.request}
						</div>
						<div class="flex items-center gap-1.5 rounded-[10px] bg-muted px-2 py-1.5 text-[11px] text-muted-foreground md:gap-2 md:px-2.5 md:py-2 md:text-[12.5px]">
							<img
								src="/agent-avatar.webp"
								alt={text.common.assistantName}
								class="size-5 shrink-0 rounded-full object-cover md:size-6"
							/>
							<span>{text.common.working}</span>
						</div>
					</div>
				{:else}
					<div class="card-rise flex flex-col gap-2">
						<div class="flex items-start gap-1.5 md:gap-2">
							<img
								src="/agent-avatar.webp"
								alt={text.common.assistantName}
								class="size-5 shrink-0 rounded-full object-cover md:size-6"
							/>
							<span class="min-w-0 flex-1 rounded-[10px] bg-muted px-2 py-1.5 text-[11px] leading-[1.38] text-foreground md:px-2.5 md:py-2 md:text-[12.5px]">
								{text.cards.anywhere.doneReply}
							</span>
						</div>
						<div class="flex items-center gap-2 rounded-[10px] border border-border bg-card px-2 py-1.5 md:px-2.5 md:py-2">
							<span class="flex size-6 shrink-0 items-center justify-center rounded-md bg-[#ea580c] text-white md:size-7">
								<FileTextIcon class="size-3.5 md:size-4" />
							</span>
							<span class="flex min-w-0 flex-col leading-tight">
								<b class="truncate text-[11px] font-semibold text-foreground md:text-[12.5px]">
									{text.cards.anywhere.fileName}
								</b>
								<small class="text-[10px] text-muted-foreground md:text-[11px]">
									{text.cards.anywhere.fileSize}
								</small>
							</span>
						</div>
					</div>
				{/if}
			</div>
		</div>
	</div>
{:else if step === 'notify'}
	<div class="flex flex-col gap-2 md:gap-2.5">
		{#each text.cards.notify.items as item, index (item.sender)}
			<div
				class="card-rise flex items-center gap-3 rounded-2xl border border-border/60 bg-card/95 px-3.5 py-2.5 text-foreground shadow-[0_14px_30px_-16px_rgb(3_26_72/0.55)] backdrop-blur-xs md:px-4 md:py-3"
				style={`animation-delay: ${80 + index * 120}ms`}
			>
				{#if item.isAgent}
					<img
						src="/agent-avatar.webp"
						alt={item.sender}
						class="size-9 shrink-0 rounded-xl object-cover"
					/>
				{:else if index === 1}
					<span
						aria-hidden="true"
						class="size-9 shrink-0 rounded-full bg-[linear-gradient(135deg,#a8d54f,#6fc7b0)]"
					></span>
				{:else}
					<span
						aria-hidden="true"
						class="size-9 shrink-0 rounded-full bg-[linear-gradient(135deg,#d076e5,#dde535)]"
					></span>
				{/if}
				<div class="min-w-0 flex-1">
					<div class="flex items-center gap-2">
						<span class="truncate text-[13.5px] font-semibold text-foreground md:text-[14.5px]">{item.sender}</span>
						<span class="ml-auto shrink-0 text-[11px] text-muted-foreground">{item.when}</span>
					</div>
					<p class="m-0 mt-0.5 truncate text-[12.5px] text-muted-foreground md:text-[13.5px]">{item.body}</p>
				</div>
			</div>
		{/each}
	</div>
{:else if step === 'permission'}
	<div class="divide-y divide-border py-0.5">
		{#each permissionOrder as key (key)}
			{@const entry = text.cards.permission[key]}
			{@const isGranted = Boolean(granted[key])}
			{@const isBusy = pendingPermission === key}
			<div class="flex items-center gap-3 px-3.5 py-3 md:px-4 md:py-2.5" data-permission={key}>
				<span class={['flex size-10 shrink-0 items-center justify-center rounded-xl md:size-9', iconStyleOf(key)]}>
					{#if key === 'accessibility'}
						<MousePointerClickIcon class="size-5 md:size-4" />
					{:else if key === 'screen'}
						<MonitorIcon class="size-5 md:size-4" />
					{:else if key === 'microphone'}
						<MicIcon class="size-5 md:size-4" />
					{:else}
						<CameraIcon class="size-5 md:size-4" />
					{/if}
				</span>
				<span class="flex min-w-0 flex-1 flex-col gap-0.5">
					<b class="text-[14.5px] font-bold leading-snug text-foreground md:text-[15px]">{entry.title}</b>
					<span class="text-[12.5px] leading-snug text-muted-foreground md:text-[13px]">{entry.description}</span>
				</span>
				{#if isGranted}
					<em class="inline-flex shrink-0 items-center gap-1 text-[13px] font-semibold not-italic text-[#0e59b4] dark:text-[#7fb2f0]">
						<CheckIcon class="size-4" />
						{text.common.granted}
					</em>
				{:else}
					<button
						type="button"
						disabled={isBusy}
						onclick={() => onGrantPermission?.(key)}
						class="relative inline-flex h-8 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-border bg-background px-3 text-[13px] font-medium text-foreground transition-colors hover:bg-muted disabled:opacity-60"
					>
						{#if isBusy}
							<LoaderCircleIcon class="size-3.5 animate-spin" />
						{:else}
							{entry.action}
						{/if}
					</button>
				{/if}
			</div>
		{/each}
	</div>
{/if}

<style>
	.card-rise {
		animation: onboarding-card-rise 0.38s cubic-bezier(0.22, 0.61, 0.36, 1) both;
	}

	.card-fade {
		animation: onboarding-card-fade 0.25s ease both;
	}

	@keyframes onboarding-card-rise {
		from {
			opacity: 0;
			transform: translateY(10px);
		}
		to {
			opacity: 1;
			transform: translateY(0);
		}
	}

	@keyframes onboarding-card-fade {
		from {
			opacity: 0;
		}
		to {
			opacity: 1;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.card-rise,
		.card-fade {
			animation: none;
		}
	}
</style>
