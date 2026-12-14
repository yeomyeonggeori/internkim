<script lang="ts">
	import { appNavigation } from '$lib/components/app-navigation.svelte';
	import AppRailContent from '$lib/components/app-rail-content.svelte';
	import AppRailFooter from '$lib/components/app-rail-footer.svelte';
	import { appRailMode } from '$lib/components/app-rail-mode.svelte';
	import AppRailShell from '$lib/components/app-rail-shell.svelte';
	import { myAttendanceToday } from '$lib/attendance/my-attendance-today.svelte';
	import { isPlainShortcut } from '$lib/keyboard-shortcut';
	import { ConfirmDeleteDialog, confirmDelete } from '$lib/components/ui/confirm-delete-dialog';
	import AppMobileNavigation from '$lib/components/app-mobile-navigation.svelte';
	import type { AppMobileNavigationItem } from '$lib/components/app-mobile-navigation.svelte';
	import HostUpdateConfirmDialog from '$lib/host/host-update-confirm-dialog.svelte';
	import { appShellText } from '$lib/i18n/app-shell-text';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { routePathOf } from '$lib/company-path';
	import type { WebAuthSession } from '$lib/web-auth-session';

	let { session, onSearch, workspaceScope = '' }: { session: WebAuthSession | null; onSearch?: () => void; workspaceScope?: string } = $props();

	const text = createPageText(appShellText);
	let isPointerInside = $state(false);

	$effect(() => {
		appRailMode.setPeeking(isPointerInside || appRailMode.isMenuOpen || myAttendanceToday.isMenuOpen);
	});

	function mobileItems(paths: string[]): AppMobileNavigationItem[] {
		return paths.flatMap(path => appNavigation.apps.filter(item => routePathOf(item.href).replace(/\/$/, '') === path));
	}
	const mobilePrimaryItems = $derived(mobileItems(['/messenger', '/attendance', '/task', '/calendar']));

	const mobileMoreItems = $derived<AppMobileNavigationItem[]>([
		...mobileItems(['/mail', '/organization', '/crm', '/data-room']),
		...appNavigation.workspace
	]);

	const profileMenuLabels = $derived({
		account: text.account,
		logOut: text.logOut,
		activeWorkspace: text.activeWorkspace,
		buzzConnect: text.buzzConnect
	});

	const hostUpdateLabels = $derived({ label: text.hostUpdate, updatingLabel: text.hostUpdating });
	const appUpdateLabels = $derived({ label: text.appUpdate, updatingLabel: text.appUpdating, failedLabel: text.appUpdateFailed });

	const isAccountPending = $derived(session === null || (session.authenticated && !appNavigation.userEmail));

	let appliedSessionKey = '';

	$effect(() => {
		const sessionKey = workspaceScope || `${session?.authenticated ?? false}:${session?.email ?? ''}`;
		if (sessionKey === appliedSessionKey) return;
		appliedSessionKey = sessionKey;
		void appNavigation.load(session);
	});

	function handleKeydown(event: KeyboardEvent) {
		myAttendanceToday.handleShortcut(event);
		if (!isPlainShortcut(event, 'Comma')) return;
		event.preventDefault();
		appRailMode.cycle();
	}

	function requestLogOut() {
		confirmDelete({
			title: text.logOutConfirmTitle,
			description: text.logOutConfirmDescription,
			confirm: { text: text.logOut },
			cancel: { text: text.cancel },
			onConfirm: appNavigation.logOut
		});
	}
</script>

<svelte:window onkeydown={handleKeydown} />

<AppRailShell onPointerInsideChange={(isInside) => (isPointerInside = isInside)}>
	<AppRailContent
		apps={appNavigation.apps}
		appsLabel={text.apps}
		workspace={appNavigation.workspace}
		workspaceLabel={text.workspace}
		currentPath={appNavigation.currentPath}
	/>
	<AppRailFooter
		contactItem={appNavigation.contactItem}
		{hostUpdateLabels}
		{appUpdateLabels}
		displayUserName={appNavigation.displayUserName}
		{isAccountPending}
		userEmail={appNavigation.userEmail}
		userMemberID={appNavigation.userMemberID}
		labels={profileMenuLabels}
		logOut={requestLogOut}
	/>
</AppRailShell>

<AppMobileNavigation
	{onSearch}
	displayUserName={appNavigation.displayUserName}
	{isAccountPending}
	isActive={appNavigation.isActive}
	logOut={requestLogOut}
	moreItems={mobileMoreItems}
	primaryItems={mobilePrimaryItems}
	{text}
	userEmail={appNavigation.userEmail}
		userMemberID={appNavigation.userMemberID}
/>

<ConfirmDeleteDialog />
<HostUpdateConfirmDialog />
