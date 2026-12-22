<script lang="ts">
	import { browser } from '$app/environment';
	import '../app.css';
	import { afterNavigate, goto, onNavigate, refreshAll } from '$app/navigation';
	import { page } from '$app/state';
	import { myAttendanceToday } from '$lib/attendance/my-attendance-today.svelte';
	import { subscribeAttendanceWrites } from '$lib/attendance/attendance-live-refresh';
	import { prefetchPersonProfiles, refreshPersonProfiles } from '$lib/messenger/person-profile-record';
	import { subscribeOrganizationWrites } from '$lib/organization/organization-live-refresh';
	import { pageActions } from '$lib/components/app-page-actions.svelte';
	import AppRail from '$lib/components/app-rail.svelte';
	import AppAskAgent from '$lib/components/app-ask-agent.svelte';
	import NoticeStrip from '$lib/components/notice-strip.svelte';
	import { pageNotices } from '$lib/components/page-notices.svelte';
	import AppAskAgentDock from '$lib/components/app-ask-agent-dock.svelte';
	import AppFloatingActionButton from '$lib/components/app-floating-action-button.svelte';
	import { FloatingActionState, setFloatingAction } from '$lib/stores/floating-action.svelte';
	import AppMoreBackBar from '$lib/components/app-more-back-bar.svelte';
	import { appNavigation } from '$lib/components/app-navigation.svelte';
	import { followFingerSwipe } from '$lib/components/follow-finger-swipe';
	import { MoreBackSwipe, moreBackSwipeRegistry } from '$lib/components/more-back-swipe.svelte';
	import { moreBackTargetOf, moreNavigationDirection, type MoreBackTarget } from '$lib/components/more-navigation';
	import { currentInPageBack, isBackSwipeHandledByPage } from '$lib/components/page-back.svelte';
	import { takePagePicture, type PagePicture } from '$lib/components/page-picture';
	import { IsMobile } from '$lib/hooks/is-mobile.svelte';
	import { focusAskAgent } from '$lib/components/ask-agent-focus';
	import { appRailMode } from '$lib/components/app-rail-mode.svelte';
	import AppRailModeMenu from '$lib/components/app-rail-mode-menu.svelte';
	import BrowserUpdateNotice from '$lib/components/browser-update-notice.svelte';
	import EffectErrorBoundary from '$lib/components/effect-error-boundary.svelte';
	import PageFailureNotice from '$lib/components/page-failure-notice.svelte';
	import { appSectionPathOf, isFullScreenApp, usesAppShell, usesWebAuthGate } from '$lib/app-shell';
	import { keepAppInVisualViewport } from '$lib/app-viewport';
	import { focusTappedFieldsWithoutScrollingPage } from '$lib/tapped-field-focus';
	import { appUpdateReady } from '$lib/native-shell/app-update-ready.svelte';
	import { followNativeSafeArea } from '$lib/native-shell/safe-area';
	import { markDocumentHydrated } from '$lib/hydrated-document';
	import { companySlugOf, routePathOf } from '$lib/company-path';
	import { isSupabaseConfigured } from '$lib/supabase-session';
	import { revalidateOnReturn, sessionRevalidationMinimumAwayMs } from '$lib/revalidate-on-return';
	import { refreshOnAnotherAccount } from '$lib/refresh-on-another-account';
	import { invalidateCentralBuzzIdentity, watchCentralBuzzIdentity } from '$lib/central-buzz-identity';
	import WebAuthGate from '$lib/components/web-auth-gate.svelte';
	import FirstSignInConsent from '$lib/consent/first-sign-in-consent.svelte';
	import { firstSignInConsent } from '$lib/consent/first-sign-in-consent-state.svelte';
	import * as Breadcrumb from '$lib/components/ui/breadcrumb/index.js';
	import { LightSwitch } from '$lib/components/ui/light-switch';
	import { Button } from '$lib/components/ui/button';
	import { Kbd } from '$lib/components/ui/kbd';
	import LinkPreviewTags from '$lib/components/link-preview-tags.svelte';
	import { LanguageSwitcher } from '$lib/components/ui/language-switcher';
	import { Separator } from '$lib/components/ui/separator/index.js';
	import * as Sidebar from '$lib/components/ui/sidebar/index.js';
	import { Toaster } from '$lib/components/ui/sonner';
	import { toast } from 'svelte-sonner';
	import * as Tooltip from '$lib/components/ui/tooltip/index.js';
	import { appShellText } from '$lib/i18n/app-shell-text';
	import { currentLocale, followLocaleOfAddress, initializeLocale, localeOptions, setLocale } from '$lib/i18n/locale.svelte';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { breadcrumbMeta } from '$lib/stores/breadcrumb-meta.svelte';
	import { isEmbeddedFrame } from '$lib/embedded';
	import { isAppShortcutMessage } from '$lib/app-shortcut-message';
	import { isPlainShortcut } from '$lib/keyboard-shortcut';
	import { arrivalBeforeRefresh } from '$lib/notifications/arrival-before-refresh';
	import { goWhereNotificationsPoint } from '$lib/notifications/opened-notification';
	import { forgetSignedInAccount } from '$lib/signed-in-account-memo';
	import { askToBeReachedOnce } from '$lib/notifications/ask-once';
	import regularLatinFont from '$lib/fonts/Freesentation-4Regular.latin.woff2?url';
	import regularHangul0Font from '$lib/fonts/Freesentation-4Regular.hangul-0.woff2?url';
	import { setPersonNameCompanyLocale } from '$lib/person-name.svelte';
	import RefreshCwIcon from '@lucide/svelte/icons/refresh-cw';
	import { ModeWatcher } from 'mode-watcher';
	import { onMount, untrack } from 'svelte';
	import { keepDeviceTimeZoneSaved } from '$lib/time-zone/device-time-zone-sync';
	import { createLazyComponent, createLazyModule, LazyComponentView } from '$lib/lazy';
	import NavigationProgressBar from '$lib/ux/navigation-progress-bar.svelte';
	import {
		isOnboardingCompleted,
		isPreviewRequested,
		shouldShowFirstRunOnboarding
	} from '$lib/onboarding/first-run-state';
	import { memberPresence } from '$lib/messenger/member-presence.svelte';
	import { workspaceIdentityKey } from '$lib/workspace-identity';

	const nativeShellBoot = createLazyModule(() => import('$lib/native-shell/boot-native-shell'));
	const memberPictureSync = createLazyModule(() => import('$lib/profile/keep-member-picture'));
	const buzzIdentityGate = createLazyComponent(() => import('$lib/components/buzz/buzz-identity-gate.svelte'));
	const appUpdateReadyDialog = createLazyComponent(() => import('$lib/native-shell/app-update-ready-dialog.svelte'));
	const missedClockOutDialog = createLazyComponent(() => import('$lib/attendance/missed-clock-out-dialog.svelte'));
	const earlyReturnDialog = createLazyComponent(() => import('$lib/attendance/early-return-dialog.svelte'));
	const moreBackUnderlay = createLazyComponent(() => import('./more/more-back-underlay.svelte'));
	const firstRunOnboarding = createLazyComponent(() => import('$lib/onboarding/first-run-onboarding.svelte'));


	let { children, data } = $props();
	setFloatingAction(new FloatingActionState());
	const text = createPageText(appShellText);
	const workspaceScope = $derived(data.workspaceScope ?? workspaceIdentityKey(data.session));
	const companySlug = $derived(companySlugOf(page.url.pathname));
	$effect.pre(() => followLocaleOfAddress(page.url.pathname));
	const isSignedIn = $derived(Boolean(data.session?.authenticated));
	const moreItemHrefs = $derived(appNavigation.mobileMoreItems.map((item) => item.href));
	const isKnownSignedOut = $derived(data.session?.authenticated === false);
	const canAskAgent = $derived(!browser || isSignedIn);
	const moreBackTarget = $derived(
		isKnownSignedOut || isEmbeddedFrame()
			? undefined
			: moreBackTargetOf({
					hasInPageBack: currentInPageBack() !== undefined,
					pathname: page.url.pathname,
					moreHref: appNavigation.morePath,
					moreItemHrefs
				})
	);
	const isMobile = new IsMobile();
	const moreBackSwipe = new MoreBackSwipe();
	let isNavigatingFromMoreSwipe = false;
	let leftPagePicture: PagePicture | undefined;
	const moreSwipeTarget = $derived(isMobile.current && !isBackSwipeHandledByPage() ? moreBackTarget : undefined);
	const pictureBehind = $derived(moreBackTarget?.kind === 'in-page' ? currentInPageBack()?.pictureBehind() : moreBackSwipe.previousPagePicture);
	$effect(() => {
		if (moreSwipeTarget) moreBackUnderlay.preload();
	});
	$effect(() => {
		moreBackSwipeRegistry.isHandlingSwipe = moreSwipeTarget !== undefined;
		return () => {
			moreBackSwipeRegistry.isHandlingSwipe = false;
		};
	});
	afterNavigate((navigation) => {
		isNavigatingFromMoreSwipe = false;
		moreBackSwipe.recordNavigation(
			navigation.from?.url.pathname,
			navigation.to?.url.pathname,
			navigation.type,
			moreItemHrefs,
			leftPagePicture
		);
		leftPagePicture = undefined;
	});
	function goBackOneStep(target: MoreBackTarget) {
		if (target.kind === 'in-page') {
			currentInPageBack()?.goBack();
			return;
		}
		if (target.kind === 'previous-page' && moreBackSwipe.hasSectionHistory) {
			history.back();
			return;
		}
		void goto(target.href).finally(() => {
			isNavigatingFromMoreSwipe = false;
			moreBackSwipe.reset();
		});
	}
	function goBackOneStepBySwipe(target: MoreBackTarget) {
		isNavigatingFromMoreSwipe = target.kind !== 'in-page';
		goBackOneStep(target);
	}

	onNavigate((navigation) => {
		leftPagePicture = moreBackTarget && isMobile.current && navigation.type !== 'popstate' ? takePagePicture() : undefined;
		if (navigation.to && isPreviewRequested(navigation.to.url.search)) {
			isOnboardingPreviewDismissed = false;
		}
		if (isNavigatingFromMoreSwipe) {
			isNavigatingFromMoreSwipe = false;
			return;
		}
		const direction = moreNavigationDirection(navigation.from?.url.pathname ?? '', navigation.to?.url.pathname ?? '', moreItemHrefs);
		if (!direction || !document.startViewTransition || !matchMedia('(max-width: 639px)').matches) return;
		const root = document.documentElement;
		return new Promise<void>((resolve) => {
			root.dataset.navigationDirection = direction;
			const transition = document.startViewTransition(async () => {
				resolve();
				await navigation.complete;
			});
			void transition.finished.finally(() => delete root.dataset.navigationDirection);
		});
	});
	const isNativeOnInit = browser && isNativeShell();
	let needsLegacyIdentity = $state(false);
	let isOnboardingReady = $state(isNativeOnInit);
	let isOnboardingDismissed = $state(isNativeOnInit ? isOnboardingCompleted() : false);
	let isOnboardingPreviewDismissed = $state(false);
	const isPreviewRequestedNow = $derived(!isOnboardingPreviewDismissed && isPreviewRequested(page.url.search));
	const showFirstRunOnboarding = $derived(
		shouldShowFirstRunOnboarding({
			isBrowser: isOnboardingReady,
			isNativeApp: isNativeShell(),
			isEmbedded: isEmbeddedFrame(),
			isSignedIn,
			usesAuthGate: usesWebAuthGate(page.url.pathname),
			isCompleted: isOnboardingDismissed,
			forcePreview: isPreviewRequestedNow
		})
	);
	const showOnboardingCover = $derived(showFirstRunOnboarding || (!isEmbeddedFrame() && isPreviewRequestedNow));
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
		if (!data.session?.authenticated) return;
		return subscribeAttendanceWrites(() => {
			if (myAttendanceToday.summary && !myAttendanceToday.isSubmitting) void myAttendanceToday.refresh();
		});
	});
	$effect(() => {
		void workspaceScope;
		if (!data.session?.authenticated) return;
		void prefetchPersonProfiles();
		return subscribeOrganizationWrites(() => {
			void refreshPersonProfiles();
		});
	});
	function isNativeShell(): boolean {
		return typeof window !== 'undefined' && Boolean((window as { isTauri?: boolean }).isTauri);
	}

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
		if (!signedInEmail || !isNativeShell()) return;
		let stopped = false;
		let stopDesktopControl = () => {};
		void nativeShellBoot
			.load()
			.then(({ startNativeDesktopControl }) => {
				if (stopped) return;
				stopDesktopControl = untrack(startNativeDesktopControl);
			})
			.catch((failure: unknown) => console.warn('this computer is not offering itself to internkim', failure));
		return () => {
			stopped = true;
			stopDesktopControl();
		};
	});
	$effect(() => {
		const place = isSignedIn && companySlug ? { workspaceScope, companySlug } : null;
		if (!isNativeShell()) return;
		let stopped = false;
		let stopMenuBarLists = () => {};
		void nativeShellBoot
			.load()
			.then(({ startMenuBarLists }) => {
				if (stopped) return;
				stopMenuBarLists = untrack(() => startMenuBarLists(place));
			})
			.catch((failure: unknown) => console.warn('the menu bar lists could not start', failure));
		return () => {
			stopped = true;
			stopMenuBarLists();
		};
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
			.then(() => {
				if (!isNativeShell()) return;
				return nativeShellBoot.load().then(({ askNativeDesktopPermission }) =>
					askNativeDesktopPermission(currentLocale.value)
				);
			})
			.catch((failure: unknown) => console.warn('this computer was not asked whether internkim may use it', failure));
	});
	$effect(() => {
		const signedInEmail = data.session?.authenticated ? data.session.email : '';
		if (!isNativeShell()) return;
		untrack(() => {
			if (!signedInEmail || signedInEmail === widgetSuppliedEmail) return;
			widgetSuppliedEmail = signedInEmail;
			void nativeShellBoot
				.load()
				.then(({ syncNativeAttendanceWidgets }) => syncNativeAttendanceWidgets())
				.catch((failure: unknown) => console.warn('the native attendance widgets could not start', failure));
		});
	});
	onMount(markDocumentHydrated);
	onMount(keepAppInVisualViewport);
	onMount(focusTappedFieldsWithoutScrollingPage);
	onMount(followNativeSafeArea);
	onMount(watchCentralBuzzIdentity);
	onMount(() => {
		needsLegacyIdentity = !isSupabaseConfigured();
		isOnboardingDismissed = isOnboardingCompleted();
		isOnboardingReady = true;
		initializeLocale();
		let cancelDeferredPicture = () => {};
		if (data.session?.authenticated) {
			const signedInEmail = data.session.email;
			const syncPicture = () => {
				void memberPictureSync
					.load()
					.then(({ keepMemberPicture }) => keepMemberPicture(signedInEmail))
					.catch((failure: unknown) => console.warn('the member picture was not kept', failure));
			};
			if (typeof requestIdleCallback === 'function') {
				const idleID = requestIdleCallback(syncPicture, { timeout: 3000 });
				cancelDeferredPicture = () => cancelIdleCallback(idleID);
			} else {
				const timerID = setTimeout(syncPicture, 1500);
				cancelDeferredPicture = () => clearTimeout(timerID);
			}
		}

		const notificationArrival = arrivalBeforeRefresh(
			(path) => goto(path),
			() => {
				forgetSignedInAccount();
				void refreshAll();
				invalidateCentralBuzzIdentity();
			}
		);
		const stopRevalidatingSession = revalidateOnReturn(window, document, notificationArrival.refresh, {
			minimumAwayMs: sessionRevalidationMinimumAwayMs
		});
		const stopRefreshingOnAnotherAccount = refreshOnAnotherAccount(notificationArrival.refresh);
		const stopFollowingNotifications = goWhereNotificationsPoint(notificationArrival.go);

		let stopped = false;
		let stopNativeShell = () => {};
		if (isNativeShell()) {
			void nativeShellBoot
				.load()
				.then(({ bootNativeShellOnMount }) => {
					if (stopped) return;
					stopNativeShell = bootNativeShellOnMount(notificationArrival.go, text);
				})
				.catch((failure: unknown) => console.warn('the native shell could not start', failure));
		}
		return () => {
			stopped = true;
			moreBackSwipe.destroy();
			cancelDeferredPicture();
			stopNativeShell();
			stopFollowingNotifications();
			stopRevalidatingSession();
			stopRefreshingOnAnotherAccount();
		};
	});

	function selectLocale(code: string) {
		if (code === 'ko' || code === 'en') setLocale(code);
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
		if (routePath.startsWith('/more')) return text.more;
		return text.task;
	}
	function handleKeydown(event: KeyboardEvent) {
		if (isPlainShortcut(event, 'Slash')) {
			event.preventDefault();
			focusAskAgent();
			return;
		}
		if (!isPlainShortcut(event, 'KeyR')) return;
		event.preventDefault();
		pageActions.refresh();
	}

	function handleFrameShortcut(event: MessageEvent<unknown>) {
		if (event.origin !== window.location.origin || !isAppShortcutMessage(event.data)) return;
		if (event.data.code === 'Slash') {
			focusAskAgent();
			return;
		}
		pageActions.refresh();
	}

	function currentReturnPath() {
		return page.url.pathname + page.url.search;
	}

	function handleOnboardingComplete() {
		isOnboardingDismissed = true;
		isOnboardingPreviewDismissed = true;
		if (!browser || !isPreviewRequested(page.url.search)) return;
		const next = new URL(page.url);
		next.searchParams.delete('onboarding');
		void goto(next.pathname + next.search + next.hash, { replaceState: true, noScroll: true, keepFocus: true });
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

<svelte:head>
	<link rel="preload" as="font" type="font/woff2" href={regularLatinFont} crossorigin="anonymous" />
	<link rel="preload" as="font" type="font/woff2" href={regularHangul0Font} crossorigin="anonymous" />
</svelte:head>

<LinkPreviewTags siteName={text.assistant} />

<svelte:window onkeydown={handleKeydown} onmessage={handleFrameShortcut} />

<ModeWatcher disableHeadScriptInjection />
<NavigationProgressBar />
<Toaster position="bottom-center" visibleToasts={3} containerAriaLabel={text.notifications} closeButtonAriaLabel={text.close} />
{#if myAttendanceToday.clockInNobodyClosed}
	<EffectErrorBoundary region="missed clock-out">
		<LazyComponentView loader={missedClockOutDialog} props={{}} />
	</EffectErrorBoundary>
{/if}
{#if myAttendanceToday.activeLeave}
	<EffectErrorBoundary region="early return">
		<LazyComponentView loader={earlyReturnDialog} props={{}} />
	</EffectErrorBoundary>
{/if}
{#if appUpdateReady.isAnnounced}
	<EffectErrorBoundary region="app update">
		<LazyComponentView loader={appUpdateReadyDialog} props={{}} />
	</EffectErrorBoundary>
{/if}
{#if needsLegacyIdentity}
	<EffectErrorBoundary region="identity enrollment">
		<LazyComponentView loader={buzzIdentityGate} props={{}} />
	</EffectErrorBoundary>
{/if}
{#if showFirstRunOnboarding}
	<EffectErrorBoundary region="first-run onboarding">
		<LazyComponentView loader={firstRunOnboarding} props={{ onComplete: handleOnboardingComplete }}>
			{#snippet fallback()}
				<div
					aria-hidden="true"
					class="internkim-onboarding-sky-bg fixed inset-0"
					style="z-index: var(--layer-panel);"
				></div>
			{/snippet}
		</LazyComponentView>
	</EffectErrorBoundary>
{:else if showOnboardingCover}
	<div
		aria-hidden="true"
		class="internkim-onboarding-sky-bg fixed inset-0"
		style="z-index: var(--layer-panel);"
	></div>
{/if}

<Tooltip.Provider>
{#if data.session?.authenticated && usesWebAuthGate(page.url.pathname) && data.hasConsented === false && !firstSignInConsent.isAccepted}
	<FirstSignInConsent />
{:else if usesAppShell(page.url.pathname)}
		{#if !isEmbeddedFrame()}
			<div data-app-chrome data-app-status-bar-backdrop aria-hidden="true" class="internkim-status-bar-fade internkim-app-status-bar-backdrop sm:hidden"></div>
		{/if}
		<Sidebar.Provider bind:open={() => appRailMode.isOpen, appRailMode.setOpen} style="--sidebar-width: 11rem;" class="internkim-app-shell flex h-[min(var(--app-viewport-height,100dvh),100%)] min-h-0 w-full bg-background text-foreground max-sm:relative max-sm:top-[var(--app-viewport-top,0px)] sm:pt-[var(--app-safe-top)]">
			{#if !isEmbeddedFrame()}
				<EffectErrorBoundary region="app rail">
					<AppRail session={data.session} {workspaceScope} />
				</EffectErrorBoundary>
			{/if}
			<div data-app-column class="flex min-w-0 flex-1 flex-col">
				<BrowserUpdateNotice />
				{#if !isEmbeddedFrame()}
					<header data-app-chrome class="internkim-app-header max-sm:hidden">
						<AppRailModeMenu class="-ml-1 max-sm:hidden" />
						<Separator orientation="vertical" class="mr-2 !h-4 max-sm:hidden" />
						<div class="internkim-app-crumbs shrink-0 pr-3 whitespace-nowrap [&_ol]:flex-nowrap">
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
						{#if canAskAgent}<AppAskAgent class="ml-auto w-full max-w-sm max-sm:hidden" showsShortcut />{/if}
						<div class={['hidden items-center gap-2 sm:flex', canAskAgent ? 'sm:ml-2' : 'sm:ml-auto']}>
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
							<LightSwitch variant="ghost" labels={text.themeLabels} />
						</div>
					</header>
				{/if}
				{#each pageNotices.shown as notice (notice)}<NoticeStrip {...notice} />{/each}
				<div class={['relative flex min-h-0 flex-1', moreBackSwipe.isSwiping && 'overflow-hidden']}>
					{#if moreBackSwipe.isSwiping && moreBackTarget}
						<LazyComponentView loader={moreBackUnderlay} props={{ target: moreBackTarget, picture: pictureBehind, style: moreBackSwipe.underlayStyle }} />
					{/if}
					<div
						bind:this={moreBackSwipe.containerElement}
						data-app-shell-scroll
						data-app-page-frame
						data-more-page={moreBackTarget ? true : undefined}
						style={moreBackSwipe.contentStyle}
						use:followFingerSwipe={moreBackSwipe.swipeOptions(moreSwipeTarget, goBackOneStepBySwipe)}
						class={['flex min-h-0 flex-1 flex-col overflow-y-auto *:shrink-0', moreBackSwipe.isSwiping && 'bg-background z-10']}
					>
						{#if usesWebAuthGate(page.url.pathname)}
							<WebAuthGate session={data.session} returnPath={currentReturnPath()}>
								{@render contained()}
							</WebAuthGate>
						{:else}
							{@render contained()}
						{/if}
					</div>
					{#if moreBackTarget}<AppMoreBackBar target={moreBackTarget} goBack={goBackOneStep} swipeStyle={moreBackSwipe.backCircleStyle} />{/if}
				</div>
				{#if !isEmbeddedFrame()}
					<AppFloatingActionButton />
					<AppAskAgentDock isShown={canAskAgent} />
				{/if}
			</div>
		</Sidebar.Provider>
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
