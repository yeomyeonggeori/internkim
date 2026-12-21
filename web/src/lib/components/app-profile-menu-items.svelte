<script lang="ts">
	import AppRailAttendanceItem from '$lib/components/app-rail-attendance-item.svelte';
	import PersonAvatar from '$lib/components/person-avatar.svelte';
	import * as DropdownMenu from '$lib/components/ui/dropdown-menu/index.js';

	let {
		displayUserName,
		userEmail,
		userMemberID = '',
		workspaceLabel
	}: {
		displayUserName: string;
		userEmail: string;
		userMemberID?: string;
		workspaceLabel: string;
	} = $props();
</script>

<DropdownMenu.Label class="p-0 font-normal">
	<div class="flex items-center gap-2 px-1 py-1.5 text-start max-sm:gap-3 max-sm:px-0 max-sm:py-2">
		<PersonAvatar name={displayUserName} email={userEmail} memberID={userMemberID} class="size-8 rounded-lg max-sm:size-10" />
		<div class="grid flex-1 text-start leading-tight max-sm:gap-0.5">
			<span class="text-foreground truncate text-sm font-medium max-sm:text-base">{displayUserName}</span>
			<span class="text-muted-foreground truncate text-xs max-sm:text-sm">{userEmail || workspaceLabel}</span>
		</div>
	</div>
</DropdownMenu.Label>
<DropdownMenu.Separator />
<AppRailAttendanceItem />
