<script lang="ts">
	import AppRailAppUpdateItem from '$lib/components/app-rail-app-update-item.svelte';
	import AppRailHostUpdateItem from '$lib/components/app-rail-host-update-item.svelte';
	import AppRailNavItem from '$lib/components/app-rail-nav-item.svelte';
	import AppRailProfileMenu from '$lib/components/app-rail-profile-menu.svelte';
	import type { AppRailItem, AppRailProfileMenuLabels } from '$lib/components/app-rail-types';
	import * as Sidebar from '$lib/components/ui/sidebar/index.js';

	let {
		contactItem,
		hostUpdateLabels,
		appUpdateLabels,
		displayUserName,
		isAccountPending,
		userEmail,
		userMemberID,
		labels
	}: {
		contactItem: AppRailItem;
		hostUpdateLabels: { label: string; updatingLabel: string };
		appUpdateLabels: { label: string; updatingLabel: string; failedLabel: string };
		displayUserName: string;
		isAccountPending: boolean;
		userEmail: string;
		userMemberID?: string;
		labels: AppRailProfileMenuLabels;
	} = $props();
</script>

<Sidebar.Footer>
	<Sidebar.Menu>
		<AppRailHostUpdateItem {...hostUpdateLabels} />
		<AppRailAppUpdateItem {...appUpdateLabels} />
		<AppRailNavItem item={contactItem} isExternal />
		<AppRailProfileMenu
			{displayUserName}
			{isAccountPending}
			{userEmail}
			{userMemberID}
			{labels}
		/>
	</Sidebar.Menu>
</Sidebar.Footer>
