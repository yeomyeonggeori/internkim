<script lang="ts">
	import { appNavigation } from '$lib/components/app-navigation.svelte';
	import { Button } from '$lib/components/ui/button';
	import * as Card from '$lib/components/ui/card';
	import { Checkbox } from '$lib/components/ui/checkbox';
	import * as Field from '$lib/components/ui/field';
	import { Spinner } from '$lib/components/ui/spinner';
	import { privacyPolicyPath, termsOfServicePath } from '$lib/company-path';
	import { aiServicesSectionId } from '$lib/privacy-policy';
	import { firstSignInConsentText } from '$lib/i18n/first-sign-in-consent-text';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { firstSignInConsent } from './first-sign-in-consent-state.svelte';
	import { recordMemberConsent } from './member-consent';

	const text = createPageText(firstSignInConsentText);
	const fieldId = $props.id();
	let agreesToPrivacy = $state(false);
	let agreesToAiProcessing = $state(false);
	let agreesToTerms = $state(false);
	let hasTriedToStart = $state(false);
	let isSigningOut = $state(false);
	let isSaving = $state(false);
	let hasSavingFailed = $state(false);
	const agreesToEverything = $derived(agreesToTerms && agreesToPrivacy && agreesToAiProcessing);
	const showsRequirement = $derived(hasTriedToStart && !agreesToEverything);

	async function start() {
		hasTriedToStart = true;
		if (!agreesToEverything || isSaving) return;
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
			<Card.Description>{text.description}</Card.Description>
		</Card.Header>
		<Card.Content>
			<form onsubmit={(event) => { event.preventDefault(); start(); }}>
				<Field.Group>
					<Field.Field orientation="horizontal" data-invalid={showsRequirement && !agreesToTerms}>
						<Checkbox id="consent-terms-{fieldId}" bind:checked={agreesToTerms} aria-invalid={showsRequirement && !agreesToTerms} />
						<Field.Content>
							<Field.Label for="consent-terms-{fieldId}">{text.termsAgreement}</Field.Label>
						</Field.Content>
						<a href={termsOfServicePath} target="_blank" rel="noopener" class="text-muted-foreground shrink-0 text-sm underline underline-offset-4 hover:text-foreground">{text.view}</a>
					</Field.Field>
					<Field.Field orientation="horizontal" data-invalid={showsRequirement && !agreesToPrivacy}>
						<Checkbox id="consent-privacy-{fieldId}" bind:checked={agreesToPrivacy} aria-invalid={showsRequirement && !agreesToPrivacy} />
						<Field.Content>
							<Field.Label for="consent-privacy-{fieldId}">{text.privacyAgreement}</Field.Label>
						</Field.Content>
						<a href={privacyPolicyPath} target="_blank" rel="noopener" class="text-muted-foreground shrink-0 text-sm underline underline-offset-4 hover:text-foreground">{text.view}</a>
					</Field.Field>
					<Field.Field orientation="horizontal" data-invalid={showsRequirement && !agreesToAiProcessing}>
						<Checkbox id="consent-ai-processing-{fieldId}" bind:checked={agreesToAiProcessing} aria-invalid={showsRequirement && !agreesToAiProcessing} />
						<Field.Content>
							<Field.Label for="consent-ai-processing-{fieldId}">{text.aiProcessingAgreement}</Field.Label>
							<Field.Description>{text.aiProcessingDescription}</Field.Description>
						</Field.Content>
						<a href={`${privacyPolicyPath}#${aiServicesSectionId}`} target="_blank" rel="noopener" class="text-muted-foreground shrink-0 text-sm underline underline-offset-4 hover:text-foreground">{text.view}</a>
					</Field.Field>
					<Field.Field>
						{#if showsRequirement}
							<p class="text-sm text-destructive" role="alert">{text.allRequired}</p>
						{:else if hasSavingFailed}
							<p class="text-sm text-destructive" role="alert">{text.savingFailed}</p>
						{/if}
						<Button type="submit" class="w-full" disabled={isSaving || isSigningOut} aria-busy={isSaving}>
							{#if isSaving}<Spinner aria-hidden="true" />{/if}
							{text.accept}
						</Button>
						<Button type="button" variant="ghost" class="w-full" onclick={signOut} disabled={isSaving || isSigningOut} aria-busy={isSigningOut}>
							{#if isSigningOut}<Spinner aria-hidden="true" />{/if}
							{text.signOut}
						</Button>
					</Field.Field>
				</Field.Group>
			</form>
		</Card.Content>
	</Card.Root>
</div>
