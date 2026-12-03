<script lang="ts">
	import '../app.css';
	import { goto, refreshAll } from '$app/navigation';
	import { page } from '$app/state';
	import { myAttendanceToday } from '$lib/attendance/my-attendance-today.svelte';
	import { pageActions } from '$lib/components/app-page-actions.svelte';
	import AppRail from '$lib/components/app-rail.svelte';
	import { appRailMode } from '$lib/components/app-rail-mode.svelte';
	import AppRailModeMenu from '$lib/components/app-rail-mode-menu.svelte';
	import BrowserUpdateNotice from '$lib/components/browser-update-notice.svelte';
	import EffectErrorBoundary from '$lib/components/effect-error-boundary.svelte';
	import PageFailureNotice from '$lib/components/page-failure-notice.svelte';
	import { appSectionPathOf, isFullScreenApp, usesAppShell, usesWebAuthGate } from '$lib/app-shell';
	import { keepAppInVisualViewport } from '$lib/app-viewport';
	import { markDocumentHydrated } from '$lib/hydrated-document';
	import { routePathOf } from '$lib/company-path';
	import { isSupabaseConfigured } from '$lib/supabase-session';
	import { revalidateOnReturn } from '$lib/revalidate-on-return';
	import { invalidateCentralBuzzIdentity, watchCentralBuzzIdentity } from '$lib/central-buzz-identity';
	import WebAuthGate from '$lib/components/web-auth-gate.svelte';
	import * as Breadcrumb from '$lib/components/ui/breadcrumb/index.js';
	import { LightSwitch } from '$lib/components/ui/light-switch';
	import { Button } from '$lib/components/ui/button';
	import { Kbd } from '$lib/components/ui/kbd';
	import { LanguageSwitcher } from '$lib/components/ui/language-switcher';
	import { Separator } from '$lib/components/ui/separator/index.js';
	import * as Sidebar from '$lib/components/ui/sidebar/index.js';
	import { Toaster } from '$lib/components/ui/sonner';
	import { toast } from 'svelte-sonner';
	import * as Tooltip from '$lib/components/ui/tooltip/index.js';
	import { appShellText } from '$lib/i18n/app-shell-text';
	import { currentLocale, initializeLocale, localeOptions, setLocale } from '$lib/i18n/locale.svelte';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { breadcrumbMeta } from '$lib/stores/breadcrumb-meta.svelte';
	import { isEmbeddedFrame } from '$lib/embedded';
	import { isAppShortcutMessage } from '$lib/app-shortcut-message';
	import { isPlainShortcut } from '$lib/keyboard-shortcut';
	import { arrivalBeforeRefresh } from '$lib/notifications/arrival-before-refresh';
	import { goWhereNotificationsPoint } from '$lib/notifications/opened-notification';
	import { forgetSignedInAccount } from '$lib/signed-in-account-memo';
	import { keepShellStatusBarOnPageTheme } from '$lib/native-shell/page-theme';
	import { keepBackGestureOffOnMainPages } from '$lib/components/main-page-back-gesture.svelte';
	import { openLinksLeavingTheAppInBrowser } from '$lib/native-shell/external-links';
	import { askToUseThisComputerOnce, keepDesktopControlled } from '$lib/native-shell/desktop-control';
	import { goWhereNativeNotificationsPoint, keepNativeDeviceClaimed } from '$lib/notifications/native-device';
	import { keepReadConversationsCleared } from '$lib/native-shell/read-notifications';
	import { askToBeReachedOnce } from '$lib/notifications/ask-once';
	import { keepWidgetSupplied } from '$lib/widget/attendance-widget-supply';
	import { keepActivityTokensClaimed } from '$lib/widget/attendance-activity-tokens';
	import { catchTheLockScreenUp } from '$lib/attendance/lock-screen-catch-up';
	import { tellWhenTheWidgetCannotFollow } from '$lib/attendance/background-refresh-notice';
	import { setPersonNameCompanyLocale } from '$lib/person-name.svelte';
	import RefreshCwIcon from '@lucide/svelte/icons/refresh-cw';
	import SearchIcon from '@lucide/svelte/icons/search';
	import { ModeWatcher } from 'mode-watcher';
	import { onMount, untrack } from 'svelte';
	import { keepMemberPicture } from '$lib/profile/keep-member-picture';
	import { keepDeviceTimeZoneSaved } from '$lib/time-zone/device-time-zone-sync';
	import { memberPresence } from '$lib/messenger/member-presence.svelte';
	import { workspaceIdentityKey } from '$lib/workspace-identity';


	let { children, data } = $props();
	const text = createPageText(appShellText);
	const workspaceScope = $derived(data.workspaceScope ?? workspaceIdentityKey(data.session));
	let isCommandPaletteOpen = $state(false);
	let hasRequestedCommandPalette = $state(false);
	$effect(() => {
		if (isCommandPaletteOpen) hasRequestedCommandPalette = true;
	});
	let needsLegacyIdentity = $state(false);
	let attendanceSessionKey = '';
	let widgetSuppliedEmail = '';
	$effect(() => setPersonNameCompanyLocale(data.companyLocale ?? ''));
	$effect.pre(() => {
		const sessionKey = workspaceScope;
		untrack(() => {
			const hasSessionChanged = sessionKey !== attendanceSessionKey;
			attendanceSessionKey = sessionKey;
			if (hasSessionChanged) myAttendanceToday.clear();
		});
	});
	$effect(() => {
		if (!data.session?.authenticated) return;
		return memberPresence.keepMineShared();
	});
	$effect(() => {
		const signedInEmail = data.session?.authenticated ? data.session.email : '';
		if (!signedInEmail) return;
		untrack(() =>
			keepDeviceTimeZoneSaved(signedInEmail).catch((failure: unknown) =>
				console.warn('this device time zone was not kept as the member time zone', failure)
			)
		);
	});
	$effect(() => {
		const signedInEmail = data.session?.authenticated ? data.session.email : '';
		if (!signedInEmail) return;
		return untrack(keepDesktopControlled);
	});
	$effect(() => {
		if (!data.session?.authenticated) return;
		askToBeReachedOnce()
			.then(
				(answer) => {
					if (answer === 'refused') toast.info(text.notifyLater);
				},
				(failure: unknown) => console.warn('this device was not asked about notifications', failure)
			)
			.then(() => askToUseThisComputerOnce(currentLocale.value))
			.catch((failure: unknown) => console.warn('this computer was not asked whether internkim may use it', failure));
	});
	$effect(() => {
		const signedInEmail = data.session?.authenticated ? data.session.email : '';
		untrack(() => {
			if (!signedInEmail || signedInEmail === widgetSuppliedEmail) return;
			widgetSuppliedEmail = signedInEmail;
			keepWidgetSupplied().catch((failure: unknown) =>
				console.warn('the widget holds no key of its own', failure)
			);
			keepActivityTokensClaimed().catch((failure: unknown) =>
				console.warn('the lock screen is not following attendance', failure)
			);
			catchTheLockScreenUp();
			tellWhenTheWidgetCannotFollow();
		});
	});
	onMount(markDocumentHydrated);
	onMount(keepAppInVisualViewport);
	onMount(openLinksLeavingTheAppInBrowser);
	onMount(watchCentralBuzzIdentity);
	onMount(keepBackGestureOffOnMainPages);
	onMount(() => {
		needsLegacyIdentity = !isSupabaseConfigured();
		initializeLocale();
		if (data.session?.authenticated) {
			keepMemberPicture(data.session.email).catch((failure: unknown) =>
				console.warn('the member picture was not kept', failure)
			);
		}
		let stopFollowingPageTheme = () => {};
		keepShellStatusBarOnPageTheme().then(
			(stop) => {
				stopFollowingPageTheme = stop;
			},
			(failure: unknown) => console.warn('the shell status bar is not following the page theme', failure)
		);

		const notificationArrival = arrivalBeforeRefresh(
			(path) => goto(path),
			() => {
				forgetSignedInAccount();
				void refreshAll();
				invalidateCentralBuzzIdentity();
			}
		);
		const stopRevalidatingSession = revalidateOnReturn(window, document, notificationArrival.refresh);
		const stopFollowingNotifications = goWhereNotificationsPoint(notificationArrival.go);
		let stopFollowingNativeNotifications = () => {};
		goWhereNativeNotificationsPoint(notificationArrival.go).then(
			(stop) => {
				stopFollowingNativeNotifications = stop;
			},
			(failure: unknown) => console.warn('the shell is not following notification taps', failure)
		);
		keepNativeDeviceClaimed().catch((failure: unknown) =>
			console.warn('this device is not claimed for push', failure)
		);
		let stopClearingReadConversations = () => {};
		keepReadConversationsCleared().then(
			(stop) => {
				stopClearingReadConversations = stop;
			},
			(failure: unknown) => console.warn('the shell is not clearing conversations read elsewhere', failure)
		);
		return () => {
			stopClearingReadConversations();
			stopFollowingPageTheme();
			stopFollowingNativeNotifications();
			stopFollowingNotifications();
			stopRevalidatingSession();
		};
	});

	function selectLocale(code: string) {
		if (code === 'ko' || code === 'en') setLocale(code);
	}

	function openCommandPalette() {
		isCommandPaletteOpen = true;
	}

	function currentApp(routePath: string) {
		if (routePath.startsWith('/auth/claim')) return text.claimTitle;
		if (routePath.startsWith('/settings')) return text.settings;
		if (routePath.startsWith('/runs')) return text.tasks;
		if (routePath.startsWith('/memory')) return text.memory;
		if (routePath.startsWith('/calendar')) return text.calendar;
		if (routePath.startsWith('/mail')) return text.mail;
		if (routePath.startsWith('/attendance')) return text.attendance;
		if (routePath.startsWith('/crm')) return text.crm;
		if (routePath.startsWith('/organization')) return text.organization;
		if (routePath.startsWith('/files')) return text.files;
		if (routePath.startsWith('/data-room')) return text.dataRoom;
		if (routePath.startsWith('/assistant')) return text.assistant;
		if (routePath.startsWith('/messenger')) return text.messenger;
		return text.task;
	}
	function handleKeydown(event: KeyboardEvent) {
		if (isCommandPaletteOpen && event.key === 'Escape') isCommandPaletteOpen = false;
		if (isCommandPaletteOpen) return;
		if (isPlainShortcut(event, 'Slash')) {
			event.preventDefault();
			isCommandPaletteOpen = true;
			return;
		}
		if (!isPlainShortcut(event, 'KeyR')) return;
		event.preventDefault();
		pageActions.refresh();
	}

	function handleFrameShortcut(event: MessageEvent<unknown>) {
		if (event.origin !== window.location.origin || !isAppShortcutMessage(event.data)) return;
		if (event.data.code === 'Slash') {
			isCommandPaletteOpen = true;
			return;
		}
		pageActions.refresh();
	}

	function currentReturnPath() {
		return page.url.pathname + page.url.search;
	}
</script>

{#snippet contained()}
	{#key workspaceScope}
	<EffectErrorBoundary region="page" resetKey={currentReturnPath()}>
		{@render children()}
		{#snippet failed()}
			<PageFailureNotice />
		{/snippet}
	</EffectErrorBoundary>
	{/key}
{/snippet}

<svelte:window onkeydown={handleKeydown} onmessage={handleFrameShortcut} />

<ModeWatcher disableHeadScriptInjection />
<Toaster position="bottom-center" visibleToasts={3} containerAriaLabel={text.notifications} closeButtonAriaLabel={text.close} />
{#if needsLegacyIdentity}
	<EffectErrorBoundary region="identity enrollment">
		{#await import('$lib/components/buzz/buzz-identity-gate.svelte') then { default: BuzzIdentityGate }}
			<BuzzIdentityGate />
		{/await}
	</EffectErrorBoundary>
{/if}

<Tooltip.Provider delayDuration={120}>
{#if usesAppShell(page.url.pathname)}
		<Sidebar.Provider bind:open={() => appRailMode.isOpen, appRailMode.setOpen} style="--sidebar-width: 11rem;" class="flex h-[min(var(--app-viewport-height,100dvh),100%)] min-h-0 w-full bg-background pt-[env(safe-area-inset-top)] text-foreground max-sm:relative max-sm:top-[var(--app-viewport-top,0px)]">
			{#if !isEmbeddedFrame()}
				<EffectErrorBoundary region="app rail">
					<AppRail session={data.session} {workspaceScope} onSearch={openCommandPalette} />
				</EffectErrorBoundary>
			{/if}
			<div class="flex min-w-0 flex-1 flex-col">
				<BrowserUpdateNotice />
				{#if !isEmbeddedFrame()}
					<header data-app-chrome class="internkim-app-header max-sm:hidden">
						<AppRailModeMenu class="-ml-1 max-sm:hidden" />
						<Separator orientation="vertical" class="mr-2 !h-4 max-sm:hidden" />
						<div class="internkim-app-crumbs flex-1">
							<Breadcrumb.Root>
								<Breadcrumb.List>
									<Breadcrumb.Item>
										{#if breadcrumbMeta.value}
											<Breadcrumb.Link
												href={appSectionPathOf(page.url.pathname)}
												data-sveltekit-preload-data="off"
												onclick={breadcrumbMeta.clear}
											>
												{currentApp(routePathOf(page.url.pathname))}
											</Breadcrumb.Link>
										{:else}
											<Breadcrumb.Page>{currentApp(routePathOf(page.url.pathname))}</Breadcrumb.Page>
										{/if}
									</Breadcrumb.Item>
									{#if breadcrumbMeta.value}
										<Breadcrumb.Separator />
										<Breadcrumb.Item>
											<Breadcrumb.Page>{breadcrumbMeta.value}</Breadcrumb.Page>
										</Breadcrumb.Item>
									{/if}
								</Breadcrumb.List>
							</Breadcrumb.Root>
						</div>
						<div class="hidden items-center gap-2 sm:flex">
							<Button
								variant="outline"
								size="sm"
								class="text-muted-foreground hidden w-48 justify-start gap-2 font-normal sm:flex"
								onclick={() => (isCommandPaletteOpen = true)}
							>
								<SearchIcon class="size-4" />
								{text.search}
								<Kbd class="ml-auto">/</Kbd>
							</Button>
							<Tooltip.Root>
									<Tooltip.Trigger>
										{#snippet child({ props })}
											<Button
												{...props}
												variant="ghost"
												size="icon-sm"
												aria-label={text.refresh}
												onclick={pageActions.refresh}
											>
												<RefreshCwIcon class={pageActions.isRefreshing ? 'animate-spin' : ''} />
											</Button>
										{/snippet}
									</Tooltip.Trigger>
									<Tooltip.Content side="bottom">
										{text.refresh}
										<Kbd>r</Kbd>
									</Tooltip.Content>
							</Tooltip.Root>
							<LanguageSwitcher
								variant="ghost"
								languages={localeOptions.map((option) => ({ code: option.value, label: option.label }))}
								value={currentLocale.value}
								ariaLabel={text.changeLanguage}
								onChange={selectLocale}
							/>
							<LightSwitch variant="ghost" />
						</div>
					</header>
				{/if}
				<div data-app-shell-scroll class="flex min-h-0 flex-1 overflow-y-auto max-sm:pb-[calc(var(--app-viewport-safe-bottom,var(--app-mobile-nav-bottom))+var(--app-mobile-nav-height))] sm:pb-0">
					{#if usesWebAuthGate(page.url.pathname)}
						<WebAuthGate session={data.session} returnPath={currentReturnPath()}>
							{@render contained()}
						</WebAuthGate>
					{:else}
						{@render contained()}
					{/if}
				</div>
			</div>
		</Sidebar.Provider>
		{#if hasRequestedCommandPalette}
			<EffectErrorBoundary region="search">
				{#await import('$lib/components/app-command-palette.svelte') then { default: AppCommandPalette }}
					<AppCommandPalette bind:open={isCommandPaletteOpen} />
				{/await}
			</EffectErrorBoundary>
		{/if}
{:else if isFullScreenApp(page.url.pathname)}
	<div class="flex h-svh w-full bg-background text-foreground">
		<WebAuthGate session={data.session} returnPath={currentReturnPath()}>
			{@render contained()}
		</WebAuthGate>
	</div>
{:else}
	{@render contained()}
{/if}
</Tooltip.Provider>
