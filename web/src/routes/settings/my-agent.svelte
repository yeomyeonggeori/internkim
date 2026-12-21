<script lang="ts">
	import { userFacingFailure } from '$lib/user-facing-failure';
	import PageNotice from '$lib/components/page-notice.svelte';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import { Button } from '$lib/components/ui/button';
	import * as Card from '$lib/components/ui/card';
	import * as Field from '$lib/components/ui/field';
	import * as Select from '$lib/components/ui/select';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import * as ToggleGroup from '$lib/components/ui/toggle-group';
	import { Input } from '$lib/components/ui/input';
	import { Switch } from '$lib/components/ui/switch';
	import { Textarea } from '$lib/components/ui/textarea';
	import { Spinner } from '$lib/components/ui/spinner';
	import { onMount } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { draftToUser, toneTraitLimit, toneTraits, userToDraft, type UserDraft } from '$lib/persona/user-draft';
	import { speechRegisterName, speechRegisterOf, speechRegisters } from '$lib/persona/registers';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import { defaultCallMe, replyLanguageOptions } from '$lib/persona/languages';
	import { updateMyAgentDocument } from './persona-api';
	import PendingControl from './pending-control.svelte';
	import { companyTimeZoneRead, myAgentDocumentRead, signedInMemberRead } from './settings-reads';
	import { companySettingsText } from './text';
	import {
		morningBriefingDefaults,
		weeklyReportDays,
		weeklyReportDefaults,
		type MorningBriefingSettings,
		type WeeklyReportSettings
	} from '$lib/persona/user-schema-defaults';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { isSupabaseConfigured, type SignedInMember } from '$lib/supabase-session';
	import type { AgentUser } from '../admin/admin-types';

	type AgentForm = { draft: UserDraft; morningBriefing: MorningBriefingSettings; weeklyReport: WeeklyReportSettings };

	const text = createPageText(companySettingsText);
	const traitLabels: Record<string, string> = text.persona.toneTraits;
	const dayLabels: Record<string, string> = text.persona.weeklyReportDays;
	const fieldID = $props.id();

	const rememberedDocument = myAgentDocumentRead.value;
	const startingForm = rememberedDocument ? formOf(rememberedDocument, signedInMemberRead.value) : unansweredForm();

	let draft = $state<UserDraft>(startingForm.draft);
	let errorMessage = $state('');
	let isLoading = $state(false);
	let isSaving = $state(false);
	let hasLoaded = $state(rememberedDocument !== undefined);
	let isFresh = $state(false);
	let companyTimeZoneName = $state(companyTimeZoneRead.value);
	let morningBriefing = $state<MorningBriefingSettings>(startingForm.morningBriefing);
	let weeklyReport = $state<WeeklyReportSettings>(startingForm.weeklyReport);

	const isDisabled = $derived(!isFresh || isSaving);
	const selectableTraits = $derived([...toneTraits, ...draft.traits.filter((trait) => !toneTraits.includes(trait))]);
	const isTraitLimitReached = $derived(draft.traits.length >= toneTraitLimit);
	const languageOptions = $derived(replyLanguageOptions(draft.languageDefault));
	const selectedRegister = $derived(speechRegisterOf(draft.register));
	const selectedLanguageLabel = $derived(languageOptions.find((option) => option.value === draft.languageDefault)?.label ?? '');

	onMount(() => {
		void load();
		const resumeLoading = () => {
			if (!isFresh && document.visibilityState === 'visible') void load();
		};
		window.addEventListener('online', resumeLoading);
		window.addEventListener('focus', resumeLoading);
		document.addEventListener('visibilitychange', resumeLoading);
		return () => {
			window.removeEventListener('online', resumeLoading);
			window.removeEventListener('focus', resumeLoading);
			document.removeEventListener('visibilitychange', resumeLoading);
		};
	});

	function unansweredForm(): AgentForm {
		return {
			draft: { ...userToDraft({ schemaVersion: 1 }), register: '' },
			morningBriefing: { enabled: false, time: '' },
			weeklyReport: { enabled: false, day: '', time: '' }
		};
	}

	function formOf(document: AgentUser, member?: SignedInMember): AgentForm {
		const answered = userToDraft(document);
		return {
			draft: member ? withMembershipDefaults(answered, member) : answered,
			morningBriefing: { ...morningBriefingDefaults(), ...answered.morningBriefing },
			weeklyReport: { ...weeklyReportDefaults(), ...answered.weeklyReport }
		};
	}

	function withMembershipDefaults(answered: UserDraft, member: SignedInMember): UserDraft {
		const languageDefault = answered.languageDefault || member.companyLocale;
		return { ...answered, languageDefault, callMe: answered.callMe || defaultCallMe(member.name, languageDefault) };
	}

	function show(form: AgentForm) {
		({ draft, morningBriefing, weeklyReport } = form);
	}

	async function load() {
		if (isLoading) return;
		isLoading = true;
		errorMessage = '';
		void loadCompanyTimeZone();
		try {
			const [loaded, member] = await Promise.all([
				myAgentDocumentRead.read(),
				isSupabaseConfigured() ? signedInMemberRead.read() : undefined
			]);
			show(formOf(loaded, member));
			hasLoaded = true;
			isFresh = true;
		} catch {
			errorMessage = text.persona.userLoadError;
		} finally {
			isLoading = false;
		}
	}

	async function loadCompanyTimeZone() {
		try {
			companyTimeZoneName = await companyTimeZoneRead.read();
		} catch {
			companyTimeZoneName = '';
		}
	}

	async function save(event: SubmitEvent) {
		event.preventDefault();
		if (isDisabled) return;
		isSaving = true;
		errorMessage = '';
		try {
			const saved = await updateMyAgentDocument(draftToUser({ ...draft, morningBriefing, weeklyReport }));
			myAgentDocumentRead.remember(saved);
			show(formOf(saved));
			toast.success(text.persona.saved);
		} catch (error) {
			errorMessage = userFacingFailure('settings my agent request failed', error, { failed: text.persona.userSaveError });
		} finally {
			isSaving = false;
		}
	}
</script>

{#snippet companyTimeZoneNote()}
	{#if companyTimeZoneName === undefined}
		<div class="flex h-5.25 items-center gap-1 text-sm text-muted-foreground">{text.persona.companyTimeZone}: <Skeleton aria-hidden="true" class="h-3.5 w-20" /></div>
	{:else}
		<Field.Description>
			{text.persona.companyTimeZone}{#if companyTimeZoneName}: {companyTimeZoneName}{/if}
		</Field.Description>
	{/if}
{/snippet}

<Card.Root>
	<Card.Header class="border-b pb-4">
		<Card.Title>{text.persona.userTitle}</Card.Title>
		<Card.Description>{text.persona.userDescription}</Card.Description>
	</Card.Header>
	<form aria-label={text.persona.userTitle} onsubmit={save} class="grid gap-6">
		{#if !hasLoaded && errorMessage}
			<PageNotice icon={TriangleAlertIcon} title={errorMessage} action={{ run: load, isRunning: isLoading }} />
		{/if}
		<Card.Content class="grid gap-5">
			{#if !hasLoaded && !errorMessage}<p role="status" aria-busy="true" aria-label={text.persona.loading} class="sr-only"></p>{/if}
			{#if hasLoaded || !errorMessage}
				<Field.Group class="grid gap-5 md:grid-cols-2">
					<Field.Field>
						<Field.Label for="{fieldID}-call-me">{text.persona.callMeLabel}</Field.Label>
						<PendingControl isPending={!hasLoaded} line="w-20">
							<Input id="{fieldID}-call-me" bind:value={draft.callMe} placeholder={text.persona.callMePlaceholder} disabled={isDisabled} />
						</PendingControl>
					</Field.Field>
					<Field.Field>
						<Field.Label for="{fieldID}-language">{text.persona.userLanguageLabel}</Field.Label>
						<PendingControl isPending={!hasLoaded} line="w-16">
							<Select.Root type="single" bind:value={draft.languageDefault} disabled={isDisabled}>
								<Select.Trigger id="{fieldID}-language" class="w-full">
									{selectedLanguageLabel}
								</Select.Trigger>
								<Select.Content>
									<Select.Group>
										{#each languageOptions as option (option.value)}
											<Select.Item value={option.value} label={option.label}>{option.label}</Select.Item>
										{/each}
									</Select.Group>
								</Select.Content>
							</Select.Root>
						</PendingControl>
					</Field.Field>
				</Field.Group>
				<Field.Field>
					<Field.Label for="{fieldID}-about">{text.persona.aboutLabel}</Field.Label>
					<PendingControl isPending={!hasLoaded} line="top-3 w-3/5 translate-y-0">
						<Textarea id="{fieldID}-about" bind:value={draft.about} placeholder={text.persona.aboutPlaceholder} disabled={isDisabled} class="min-h-20" />
					</PendingControl>
				</Field.Field>
				<Field.Field>
					<Field.Label for="{fieldID}-preferences">{text.persona.preferencesLabel}</Field.Label>
					<PendingControl isPending={!hasLoaded} line="top-3 w-2/5 translate-y-0">
						<Textarea id="{fieldID}-preferences" bind:value={draft.preferencesText} placeholder={text.persona.linesPlaceholder} disabled={isDisabled} class="min-h-28" />
					</PendingControl>
				</Field.Field>
				<Field.Group class="grid gap-5 md:grid-cols-2">
					<Field.Field>
						<Field.Label for="{fieldID}-register">{text.persona.toneRegisterLabel}</Field.Label>
						<PendingControl isPending={!hasLoaded} line="w-16">
							<Select.Root type="single" bind:value={draft.register} disabled={isDisabled}>
								<Select.Trigger id="{fieldID}-register" class="w-full">
									{speechRegisterName(draft.register, currentLocale.value)}
								</Select.Trigger>
								<Select.Content>
									<Select.Group>
										{#each speechRegisters as register (register.value)}
											<Select.Item value={register.value} label={speechRegisterName(register.value, currentLocale.value)}>{speechRegisterName(register.value, currentLocale.value)}</Select.Item>
										{/each}
									</Select.Group>
								</Select.Content>
							</Select.Root>
						</PendingControl>
						{#if selectedRegister}
							<Field.Description class="grid gap-0.5">
								<span>{selectedRegister.korean.example}</span>
								<span>{selectedRegister.english.example}</span>
							</Field.Description>
						{:else if !hasLoaded}
							<div aria-hidden="true" class="grid gap-0.5">
								<div class="flex h-5.25 items-center"><Skeleton class="h-3.5 w-3/4" /></div>
								<div class="flex h-5.25 items-center"><Skeleton class="h-3.5 w-full" /></div>
							</div>
						{/if}
					</Field.Field>
					<Field.Field>
						<Field.Label>{text.persona.traitsLabel}</Field.Label>
						<ToggleGroup.Root type="multiple" bind:value={draft.traits} variant="outline" size="sm" spacing={2} disabled={isDisabled} aria-label={text.persona.traitsLabel} class="flex-wrap justify-start">
							{#each selectableTraits as trait (trait)}
								<ToggleGroup.Item value={trait} disabled={isDisabled || (isTraitLimitReached && !draft.traits.includes(trait))}>
									{traitLabels[trait] || trait}
								</ToggleGroup.Item>
							{/each}
						</ToggleGroup.Root>
					</Field.Field>
				</Field.Group>
				<Field.Set>
					<Field.Legend>{text.persona.morningBriefingTitle}</Field.Legend>
					<Field.Description>
						{text.persona.morningBriefingDescription}
					</Field.Description>
					<Field.Group>
						<Field.Field orientation="horizontal">
							<Field.Label for="{fieldID}-morning-briefing-enabled">{text.persona.morningBriefingEnabled}</Field.Label>
							{#if hasLoaded}
								<Switch id="{fieldID}-morning-briefing-enabled" bind:checked={morningBriefing.enabled} disabled={isDisabled} />
							{:else}
								<Skeleton aria-hidden="true" class="h-[18.4px] w-8 rounded-full" />
							{/if}
						</Field.Field>
						<Field.Field>
							<Field.Label for="{fieldID}-morning-briefing-time">{text.persona.morningBriefingTime}</Field.Label>
							<PendingControl isPending={!hasLoaded} line="w-12">
								<Input id="{fieldID}-morning-briefing-time" type="time" bind:value={morningBriefing.time} required disabled={isDisabled} />
							</PendingControl>
							{@render companyTimeZoneNote()}
						</Field.Field>
					</Field.Group>
				</Field.Set>
				<Field.Set>
					<Field.Legend>{text.persona.weeklyReportTitle}</Field.Legend>
					<Field.Description>
						{text.persona.weeklyReportDescription}
					</Field.Description>
					<Field.Group>
						<Field.Field orientation="horizontal">
							<Field.Label for="{fieldID}-weekly-report-enabled">{text.persona.weeklyReportEnabled}</Field.Label>
							{#if hasLoaded}
								<Switch id="{fieldID}-weekly-report-enabled" bind:checked={weeklyReport.enabled} disabled={isDisabled} />
							{:else}
								<Skeleton aria-hidden="true" class="h-[18.4px] w-8 rounded-full" />
							{/if}
						</Field.Field>
						<div class="grid gap-5 md:grid-cols-2">
							<Field.Field>
								<Field.Label for="{fieldID}-weekly-report-day">{text.persona.weeklyReportDay}</Field.Label>
								<PendingControl isPending={!hasLoaded} line="w-14">
									<Select.Root type="single" bind:value={weeklyReport.day} disabled={isDisabled}>
										<Select.Trigger id="{fieldID}-weekly-report-day" class="w-full">
											{dayLabels[weeklyReport.day] ?? weeklyReport.day}
										</Select.Trigger>
										<Select.Content>
											<Select.Group>
												{#each weeklyReportDays as day (day)}
													<Select.Item value={day} label={dayLabels[day]}>{dayLabels[day]}</Select.Item>
												{/each}
											</Select.Group>
										</Select.Content>
									</Select.Root>
								</PendingControl>
							</Field.Field>
							<Field.Field>
								<Field.Label for="{fieldID}-weekly-report-time">{text.persona.weeklyReportTime}</Field.Label>
								<PendingControl isPending={!hasLoaded} line="w-12">
									<Input id="{fieldID}-weekly-report-time" type="time" bind:value={weeklyReport.time} required disabled={isDisabled} />
								</PendingControl>
								{@render companyTimeZoneNote()}
							</Field.Field>
						</div>
					</Field.Group>
				</Field.Set>
				{#if errorMessage}
					<Field.Error>{errorMessage}</Field.Error>
					{#if !isFresh}<Button type="button" variant="outline" onclick={load} class="w-fit">{text.persona.retryLoad}</Button>{/if}
				{/if}
			{/if}
		</Card.Content>
		{#if hasLoaded || !errorMessage}
			<Card.Footer class="justify-end">
				<Button type="submit" disabled={isDisabled}>
					{#if isSaving}
						<Spinner data-icon="inline-start" />
					{/if}
					{text.persona.save}
				</Button>
			</Card.Footer>
		{/if}
	</form>
</Card.Root>
