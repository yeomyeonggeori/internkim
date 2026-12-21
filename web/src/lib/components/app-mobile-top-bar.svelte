<script lang="ts">
	import AppAskAgent from '$lib/components/app-ask-agent.svelte';
	import { appNavigation } from '$lib/components/app-navigation.svelte';
	import AppProfileMenuItems from '$lib/components/app-profile-menu-items.svelte';
	import { myAttendanceToday } from '$lib/attendance/my-attendance-today.svelte';
	import PersonAvatar from '$lib/components/person-avatar.svelte';
	import * as DropdownMenu from '$lib/components/ui/dropdown-menu/index.js';
	import { appShellText } from '$lib/i18n/app-shell-text';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { followScrollTuck } from '$lib/components/scroll-direction';
	import { cn } from '$lib/utils';

	let { class: className = '' }: { class?: string } = $props();

	const text = createPageText(appShellText);
	const tappableHeaderHeight = 56;
	let isTucked = $state(false);
	let header = $state<HTMLElement | null>(null);

	const barHeight = 52;

	$effect(() => followScrollTuck((shouldTuck) => (isTucked = shouldTuck && !isAsking()), { alwaysShownWithinPixels: barHeight }));

	function untuckOnHeaderTap(event: PointerEvent): void {
		if (!isTucked || !header) return;
		const headerBottom = header.getBoundingClientRect().bottom;
		if (event.clientY > headerBottom + tappableHeaderHeight) return;
		if (event.target instanceof Element && event.target.closest('button, a, input, textarea, select, [role="button"]')) return;
		isTucked = false;
	}

	function isAsking(): boolean {
		return document.activeElement instanceof HTMLElement && document.activeElement.matches('[data-ask-agent]');
	}
</script>

<svelte:document onpointerup={untuckOnHeaderTap} />

<header
	bind:this={header}
	data-app-chrome
	data-tucked={isTucked && !myAttendanceToday.isMenuOpen}
	class={cn('group/top-bar grid grid-rows-[1fr] pt-(--app-safe-top) transition-[grid-template-rows] duration-250 ease-(--ease-out-strong) data-[tucked=true]:grid-rows-[0fr] motion-reduce:transition-none', className)}
>
	<div class="flex min-h-0 flex-col justify-end overflow-hidden">
	<div class="transition-[translate,opacity] duration-250 ease-(--ease-out-strong) group-data-[tucked=true]/top-bar:-translate-y-2 group-data-[tucked=true]/top-bar:opacity-0 motion-reduce:transition-none motion-reduce:group-data-[tucked=true]/top-bar:translate-y-0">
	<div class="flex items-center px-2 py-2">
	<AppAskAgent class="flex-1" />
	<DropdownMenu.Root bind:open={myAttendanceToday.isMenuOpen}>
		<DropdownMenu.Trigger>
			{#snippet child({ props })}
				<button {...props} type="button" aria-label={text.account} class="ml-2 shrink-0 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
					<PersonAvatar name={appNavigation.displayUserName} email={appNavigation.userEmail} memberID={appNavigation.userMemberID} class="size-8 rounded-lg" />
				</button>
			{/snippet}
		</DropdownMenu.Trigger>
		<DropdownMenu.Content align="end" sideOffset={4} class="min-w-56 rounded-lg">
			<AppProfileMenuItems displayUserName={appNavigation.displayUserName} userEmail={appNavigation.userEmail} userMemberID={appNavigation.userMemberID} workspaceLabel={text.activeWorkspace} />
		</DropdownMenu.Content>
	</DropdownMenu.Root>
	</div>
	</div>
	</div>
</header>
