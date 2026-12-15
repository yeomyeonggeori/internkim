<script lang="ts">
	import { appNavigation } from '$lib/components/app-navigation.svelte';
	import { Button } from '$lib/components/ui/button';
	import * as Card from '$lib/components/ui/card';
	import { Spinner } from '$lib/components/ui/spinner';
	import { privacyPolicyPath, termsOfServicePath } from '$lib/company-path';
	import { firstSignInConsentText } from '$lib/i18n/first-sign-in-consent-text';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { privacyLabel } from '$lib/i18n/privacy-label';
	import { termsLabel } from '$lib/i18n/terms-label';
	import { firstSignInConsent } from './first-sign-in-consent-state.svelte';
	import { recordMemberConsent } from './member-consent';

	const text = createPageText(firstSignInConsentText);
	let isSigningOut = $state(false);
	let isSaving = $state(false);
	let hasSavingFailed = $state(false);

	async function start() {
		if (isSaving) return;
		isSaving = true;
		hasSavingFailed = false;
		try {
			await recordMemberConsent();
		} catch (failure) {
			console.warn('the consent was not recorded', failure);
			hasSavingFailed = true;
			return;
		} finally {
			isSaving = false;
		}
		firstSignInConsent.accept();
	}

	async function signOut() {
		isSigningOut = true;
		await appNavigation.logOut();
	}
</script>

<div class="flex min-h-svh w-full items-center justify-center bg-background p-6 text-foreground">
	<Card.Root class="mx-auto w-full max-w-md">
		<Card.Header>
			<Card.Title class="text-2xl">{text.title}</Card.Title>
			<Card.Description>{text.aiProcessing}</Card.Description>
		</Card.Header>
		<Card.Content class="flex flex-col gap-3">
			{#if hasSavingFailed}
				<p class="text-sm text-destructive" role="alert">{text.savingFailed}</p>
			{/if}
			<Button class="w-full" onclick={start} disabled={isSaving || isSigningOut} aria-busy={isSaving}>
				{#if isSaving}<Spinner aria-hidden="true" />{/if}
				{text.accept}
			</Button>
			<p class="text-muted-foreground text-center text-sm">
				{text.noticeBeforeTerms}<a href={termsOfServicePath} target="_blank" rel="noopener" class="underline underline-offset-4 hover:text-foreground">{termsLabel[currentLocale.value]}</a>{text.noticeBetweenDocuments}<a href={privacyPolicyPath} target="_blank" rel="noopener" class="underline underline-offset-4 hover:text-foreground">{privacyLabel[currentLocale.value]}</a>{text.noticeAfterPrivacy}
			</p>
			<Button variant="ghost" class="w-full" onclick={signOut} disabled={isSaving || isSigningOut} aria-busy={isSigningOut}>
				{#if isSigningOut}<Spinner aria-hidden="true" />{/if}
				{text.signOut}
			</Button>
		</Card.Content>
	</Card.Root>
</div>
