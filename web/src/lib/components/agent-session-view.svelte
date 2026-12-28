<script lang="ts">
	import { untrack } from 'svelte';
	import { page } from '$app/state';
	import { appNavigation } from '$lib/components/app-navigation.svelte';
	import Channel from '$lib/components/channel/channel.svelte';
	import type { OutgoingMessage } from '$lib/components/channel/channel-composer.svelte';
	import { companyPathOf, companySlugOf } from '$lib/company-path';
	import { channelText } from '$lib/i18n/channel-text';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { createConversationReading } from '$lib/messenger/conversation-reading';
	import { messengerUnread } from '$lib/messenger/unread-total.svelte';
	import { isInsideTauriPhoneShell } from '$lib/native-shell/shell';
	import { resolveWelcomeSetup, type WelcomeSetupActionKey, type WelcomeSetupHeadingKey } from '$lib/onboarding/welcome-setup';
	import { givenNameOf } from '$lib/person-name';
	import { isSupabaseConfigured } from '$lib/supabase';
	import { boxesRead } from '../../routes/settings/settings-reads';
	import { isCompanyServed } from '../../routes/settings/setup/box-step';

	let {
		channelID,
		sessionRootID = $bindable(null),
		isSessionStoppable = $bindable(false),
		isComposerOutsideOnPhone = false,
		showsDates = true,
		composerPlaceholder
	}: {
		channelID: string | undefined;
		sessionRootID?: string | null;
		isSessionStoppable?: boolean;
		isComposerOutsideOnPhone?: boolean;
		showsDates?: boolean;
		composerPlaceholder?: string;
	} = $props();

	const text = createPageText(channelText);
	const { readThrough } = createConversationReading(messengerUnread.showReadThrough);
	let channel = $state<Channel | null>(null);

	$effect(() => {
		if (!isSupabaseConfigured() || !page.data.session?.authenticated || appNavigation.adminRole !== 'admin') return;
		const cached = untrack(() => boxesRead.value);
		const isAlreadyReady =
			cached !== undefined && isCompanyServed(cached) && (cached.hasModelKey || cached.creditsCanPayForModels);
		if (!isAlreadyReady) void boxesRead.read().catch(() => undefined);
	});

	const welcomeSetup = $derived.by(() => {
		if (!isSupabaseConfigured() || !page.data.session?.authenticated) return null;
		if (boxesRead.value === undefined) return null;
		return resolveWelcomeSetup({
			isAdmin: appNavigation.adminRole === 'admin',
			hasBox: isCompanyServed(boxesRead.value),
			isFunded: boxesRead.value.hasModelKey || boxesRead.value.creditsCanPayForModels,
			isPhoneApp: isInsideTauriPhoneShell()
		});
	});

	const headingByKey: Record<WelcomeSetupHeadingKey, string | undefined> = $derived({
		ready: undefined,
		needMini: text.setupNeedMini,
		needFund: text.setupNeedFund,
		waitingForAdmin: text.setupWaitingForAdmin
	});

	const actionLabelByKey: Record<WelcomeSetupActionKey, string> = $derived({
		connect: text.setupActionConnect,
		billing: text.setupActionBilling,
		invite: text.setupActionInvite
	});

	const companySlug = $derived(companySlugOf(page.url.pathname));
	const greetingTitle = $derived(welcomeSetup && !welcomeSetup.isReady ? headingByKey[welcomeSetup.headingKey] : undefined);
	const greetingActions = $derived(
		welcomeSetup && !welcomeSetup.isReady
			? welcomeSetup.actions.map((action) => ({ label: actionLabelByKey[action.key], href: companyPathOf(companySlug, action.path) }))
			: []
	);

	export async function sendFromOutside(message: OutgoingMessage): Promise<void> {
		await channel?.sendFromOutside(message);
	}

	export function stopSession(): void {
		void channel?.stopSession();
	}
</script>

<Channel
	bind:this={channel}
	channelId={channelID}
	isAwaitingChannel={channelID === undefined}
	currentUserEmail={page.data.session?.authenticated ? page.data.session.email : ''}
	threadLayout="focus"
	greetingName={givenNameOf(appNavigation.userName)}
	{greetingTitle}
	{greetingActions}
	isSessionView
	{isComposerOutsideOnPhone}
	{showsDates}
	{composerPlaceholder}
	bind:sessionRootID
	bind:isSessionStoppable
	onReadThrough={(messageID, threadRootID, readChannelID) => readThrough(readChannelID, messageID, threadRootID)}
/>
