<script lang="ts">
	import AppProfileMenuItems from '$lib/components/app-profile-menu-items.svelte';
	import { myAttendanceToday } from '$lib/attendance/my-attendance-today.svelte';
	import PersonAvatar from '$lib/components/person-avatar.svelte';
	import type { AppRailProfileMenuLabels } from '$lib/components/app-rail-types';
	import * as DropdownMenu from '$lib/components/ui/dropdown-menu/index.js';
	import { Kbd } from '$lib/components/ui/kbd';
	import * as Sidebar from '$lib/components/ui/sidebar/index.js';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import * as Tooltip from '$lib/components/ui/tooltip/index.js';
	import { mergeProps } from 'bits-ui';
	import ChevronsUpDownIcon from '@lucide/svelte/icons/chevrons-up-down';

	let {
		displayUserName,
		isAccountPending,
		userEmail,
		userMemberID,
		labels
	}: {
		displayUserName: string;
		isAccountPending: boolean;
		userEmail: string;
		userMemberID?: string;
		labels: AppRailProfileMenuLabels;
	} = $props();
</script>

<Sidebar.MenuItem>
	<DropdownMenu.Root bind:open={myAttendanceToday.isMenuOpen}>
		<DropdownMenu.Trigger>
			{#snippet child({ props: triggerProps })}
				<Tooltip.Root>
					<Tooltip.Trigger>
						{#snippet child({ props: tooltipProps })}
							<Sidebar.MenuButton
								{...mergeProps(triggerProps, tooltipProps)}
								size="lg"
								aria-label={displayUserName}
								class="data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground"
							>
								{#if isAccountPending}
									<Skeleton class="size-8 shrink-0 rounded-lg" />
									<div class="grid flex-1 gap-1">
										<Skeleton class="h-3.5 w-20" />
										<Skeleton class="h-3 w-28" />
									</div>
								{:else}
									<PersonAvatar name={displayUserName} email={userEmail} memberID={userMemberID ?? ''} class="size-8 rounded-lg" />
									<div class="grid flex-1 text-left text-sm leading-tight">
										<span class="truncate font-medium">{displayUserName}</span>
										<span class="truncate text-xs">{userEmail || labels.activeWorkspace}</span>
									</div>
								{/if}
								<ChevronsUpDownIcon class="ml-auto" />
							</Sidebar.MenuButton>
						{/snippet}
					</Tooltip.Trigger>
					<Tooltip.Content side="right">
						{labels.account}
						<Kbd>.</Kbd>
					</Tooltip.Content>
				</Tooltip.Root>
			{/snippet}
		</DropdownMenu.Trigger>
		<DropdownMenu.Content
			side="right"
			align="end"
			sideOffset={4}
			class="w-(--bits-dropdown-menu-anchor-width) min-w-56 rounded-lg"
			data-app-rail-profile-menu
		>
			<AppProfileMenuItems {displayUserName} {userEmail} {userMemberID} workspaceLabel={labels.activeWorkspace} />
		</DropdownMenu.Content>
	</DropdownMenu.Root>
</Sidebar.MenuItem>
