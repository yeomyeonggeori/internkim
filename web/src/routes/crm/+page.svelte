<script lang="ts">
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import { page } from '$app/state';
	import { replaceState } from '$app/navigation';
	import { Button } from '$lib/components/ui/button';
	import * as Select from '$lib/components/ui/select';
	import * as Tabs from '$lib/components/ui/tabs';
	import * as Collapsible from '$lib/components/ui/collapsible';
	import { MediaQuery } from 'svelte/reactivity';
	import * as UnderlineTabs from '$lib/components/ui/underline-tabs';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { isSupabaseConfigured, supabaseMemberRole } from '$lib/supabase-session';
	import AlertCircleIcon from '@lucide/svelte/icons/alert-circle';
	import CheckCircle2Icon from '@lucide/svelte/icons/check-circle-2';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import FilterIcon from '@lucide/svelte/icons/sliders-horizontal';
	import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
	import XIcon from '@lucide/svelte/icons/x';
	import { untrack } from 'svelte';
	import CRMActivityDetailSheet from './crm-activity-detail-sheet.svelte';
	import CRMActivityTable from './crm-activity-table.svelte';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { createLazyComponent, LazyComponentView } from '$lib/lazy';
	import CRMContactEditSheet from './crm-contact-edit-sheet.svelte';
	import CRMContactTable from './crm-contact-table.svelte';
	import { crmFixtureMode } from './dev-crm-fixture';
	import CRMExportDialog from './crm-export-dialog.svelte';
	import CRMImportDialog from './crm-import-dialog.svelte';
	import type { CRMRecordImportKind } from '$lib/crm/crm-record-import';
	import CRMMoreMenu from './crm-more-menu.svelte';
	import type { CRMExportSource, CRMExportTab } from './crm-export-table';
	import { browserTimeZone } from './crm-mappers';
	import { currentCRMDate } from './crm-date';
	import { crmDefinitionLabel, crmLabel } from './crm-labels';
	import CRMKPICell from './crm-kpi-card.svelte';
	import CRMOpportunityEditSheet from './crm-opportunity-edit-sheet.svelte';
	import { CRMPageController } from './crm-page-controller.svelte';
	import { rememberedCRMRole, rememberCRMRole } from './crm-data-cache';
	import CRMPipelineBoard from './crm-pipeline-board.svelte';
	import type { CRMPipelineBoardMoveRequest } from './crm-pipeline-board-drag';
	import CRMProgressTable from './crm-progress-table.svelte';
	import CRMRecordSheet from './crm-record-sheet.svelte';
	import CRMRelationshipDetailSheet from './crm-relationship-detail-sheet.svelte';
	import CRMRelationshipEditSheet from './crm-relationship-edit-sheet.svelte';
	import CRMRelationshipTable from './crm-relationship-table.svelte';
	import * as Card from '$lib/components/ui/card';
	import FilterCombobox from '$lib/components/filter-combobox.svelte';
	import { buildCRMKPICards } from './crm-kpi';
	import { crmViewCurrency, isViewCurrencyAvailable } from './crm-view-currency.svelte';
	import { dealStageIcon } from './crm-status-icons';
	import CRMViewCurrencySelect from './crm-view-currency-select.svelte';
	import type {
		CRMMoneyTotals,
		CRMOrganization,
		CRMOrganizationStatus,
		CRMActivity,
		CRMActivityEditDraft,
		CRMActivityKind,
		CRMContact,
		CRMCreateDraft,
		CRMOpportunity,
	CRMOpportunityStage,
		CRMProgressKind,
		CRMRecordKind
	} from './crm-types';
	import {
		crmImportanceOptions,
		crmLastContactWindowOptions,
		crmOrganizationStatusOptions,
		findOrganizationByID,
		opportunityStageLabel,
		organizationMatchesFacets,
		type CRMImportanceFilter,
		type CRMLastContactWindow,
		type CRMOrganizationStatusFilter,
		type CRMOrganizationTypeFilter,
		type CRMRelationshipFacets,
		type CRMTab
	} from './crm-view-model';
	import { crmText } from './text';
	import type { TaskDefinitions } from '../task/task-types';

	type RelationshipView = 'all' | 'mine';
	type PipelineView = 'table' | 'board';
	type PipelineFilter = CRMProgressKind | 'all';
	type ActivityView = CRMActivityKind | 'all';

	const crmReportDashboard = createLazyComponent(() => import('./crm-report-dashboard.svelte'));
	const crmDefinitionsEditor = createLazyComponent(() => import('./crm-definitions-editor.svelte'));

	function preloadCRMTab(tab: CRMTab): void {
		if (tab === 'reports') crmReportDashboard.preload();
		else if (tab === 'definitions') crmDefinitionsEditor.preload();
	}

	const text = createPageText(crmText);
	const controller = new CRMPageController(text);
	const currencyCatalogue = $derived(controller.currencyCatalogue);
	const companyBaseCurrency = $derived(controller.companyBaseCurrency);
	const organizationTypeDefinitions = $derived(controller.vocabulary.organization_types);
	let isExportOpen = $state(false);
	let exportTab = $state<CRMExportTab>('relationships');
	const exportSource: CRMExportSource = $derived({
		organizations: controller.organizations,
		contacts: controller.contacts,
		opportunities: controller.opportunities,
		activities: controller.activities,
		organizationTypeDefinitions,
		pipelines: controller.pipelines,
		stages: controller.stages,
		companyBaseCurrency,
		timeZone: browserTimeZone(),
		text
	});
	function openExport(tab: CRMExportTab): void {
		exportTab = tab;
		isExportOpen = true;
	}
	let isImportOpen = $state(false);
	let importKind = $state<CRMRecordImportKind>('organization');
	function openImport(kind: CRMRecordImportKind): void {
		importKind = kind;
		isImportOpen = true;
	}
	const initialRole = crmFixtureMode ? true : rememberedCRMRole(page.data.session?.email ?? '');
	let isAdmin = $state(initialRole ?? false);
	let isRoleKnown = $state(initialRole !== undefined);
	const tabItems: Array<{ value: CRMTab; label: string }> = $derived([
		{ value: 'relationships', label: text.relationships },
		{ value: 'contacts', label: text.contactDirectory },
		{ value: 'pipeline', label: text.pipeline },
		{ value: 'activities', label: text.activities },
		{ value: 'reports', label: text.reports },
		...(isAdmin ? [{ value: 'definitions' as CRMTab, label: text.definitions.title }] : [])
	]);

	let selectedTab = $state<CRMTab>('relationships');
	let selectedStatus = $state<CRMOrganizationStatusFilter>('all');
	const isMobile = new MediaQuery('(max-width: 639px)');
	let showsMetrics = $state(false);
	let showsRelationshipFilters = $state(false);
	let selectedType = $state<CRMOrganizationTypeFilter>('all');
	let selectedImportance = $state<CRMImportanceFilter>('all');
	let selectedLastContact = $state<CRMLastContactWindow>('all');
	let selectedStage = $state<CRMOpportunityStage | 'all'>('all');
	let relationshipView = $state<RelationshipView>('all');
	let activityView = $state<ActivityView>('all');
	let pipelineView = $state<PipelineView>('table');
	let selectedPipeline = $state<PipelineFilter>('all');
	let selectedOrganizationID = $state<string | null>(null);
	let selectedContactID = $state<string | null>(null);
	let selectedOpportunityID = $state<string | null>(null);
	let requestedOpportunityStage = $state<CRMOpportunityStage | undefined>();
	let selectedActivityID = $state<string | null>(null);
	let isOrganizationSheetOpen = $state(false);
	let isRelationshipEditOpen = $state(false);
	let isContactEditOpen = $state(false);
	let isOpportunityEditOpen = $state(false);
	let isActivityEditOpen = $state(false);
	let isRecordSheetOpen = $state(false);
	let createKind = $state<CRMRecordKind>('relationship');
	let createOrganizationID = $state('');
	let feedbackMessage = $state('');
	let activityKinds = $derived(controller.activityKindOptions);
	let organizationTypeFilters = $derived<CRMOrganizationTypeFilter[]>(['all', ...controller.organizationTypeOptions]);
	let statusFilterOptions = $derived(
		crmOrganizationStatusOptions
			.filter((status) => status !== 'all')
			.map((status) => ({ value: status, label: text.organizationStatuses[status as CRMOrganizationStatus] }))
	);
	let typeFilterOptions = $derived(
		organizationTypeFilters
			.filter((organizationType) => organizationType !== 'all')
			.map((organizationType) => ({
				value: organizationType,
				label: crmDefinitionLabel(organizationTypeDefinitions, text.organizationTypes, organizationType)
			}))
	);
	let pipelineFilterOptions = $derived(
		controller.pipelines.map((pipeline) => ({ value: pipeline.pipeline, label: pipeline.label }))
	);
	let activityKindFilterOptions = $derived(
		activityKinds.map((activityKind) => ({ value: activityKind, label: crmLabel(text.activityKinds, activityKind) }))
	);
	let importanceFilterOptions = $derived(
		crmImportanceOptions.map((importance) => ({ value: importance, label: text.importanceLabels[importance] }))
	);
	let lastContactFilterOptions = $derived(
		crmLastContactWindowOptions.map((window) => ({ value: window, label: text.lastContactWindows[window] }))
	);
	let stageFilterOptions = $derived(
		controller.stages.map((stage) => ({ value: stage.stage, label: opportunityStageLabel(controller.stages, stage.stage, text) }))
	);
	let relationshipFacets = $derived<CRMRelationshipFacets>({
		status: selectedStatus,
		type: selectedType,
		importance: selectedImportance,
		lastContact: selectedLastContact
	});
	let relationshipFacetCount = $derived(
		[selectedStatus, selectedType, selectedImportance, selectedLastContact].filter((value) => value !== 'all').length
	);
	let hasRelationshipFacets = $derived(relationshipFacetCount > 0);
	let relationshipFilterLabel = $derived(
		relationshipFacetCount > 0 ? `${text.filters} ${relationshipFacetCount}` : text.filters
	);
	let hasPipelineFacets = $derived(selectedPipeline !== 'all' || selectedStage !== 'all');

	function resetRelationshipFacets(): void {
		selectedStatus = 'all';
		selectedType = 'all';
		selectedImportance = 'all';
		selectedLastContact = 'all';
	}

	function resetPipelineFacets(): void {
		selectedPipeline = 'all';
		selectedStage = 'all';
	}

	$effect(() => {
		const requestedOrganizationID = page.url.searchParams.get('organization');
		const requestedContactID = page.url.searchParams.get('contact');
		if (!requestedOrganizationID && !requestedContactID) return;
		if (requestedOrganizationID) openOrganization(requestedOrganizationID);
		if (requestedContactID) openContactEdit(requestedContactID);
		replaceState('/crm', page.state);
	});

	$effect(() => {
		const email = page.data.session?.email ?? '';
		untrack(() => {
			if (controller.currentEmail && controller.currentEmail !== email) {
				isOrganizationSheetOpen = false;
				isRelationshipEditOpen = false;
				isContactEditOpen = false;
				isOpportunityEditOpen = false;
				isActivityEditOpen = false;
				isRecordSheetOpen = false;
				relationshipView = 'all';
				feedbackMessage = '';
			}
		});
		let active = true;
		untrack(() => { void controller.load(email); });
		const cachedRole = crmFixtureMode ? true : rememberedCRMRole(email);
		isAdmin = cachedRole ?? false;
		isRoleKnown = cachedRole !== undefined;
		if (isSupabaseConfigured()) void supabaseMemberRole().then((role) => {
			if (!active) return;
			const nextIsAdmin = role === 'admin';
			rememberCRMRole(email, nextIsAdmin);
			isAdmin = nextIsAdmin;
			isRoleKnown = true;
		}).catch(() => {});
		return () => { active = false; controller.dispose(); };
	});

	$effect(() => {
		if (!isAdmin && selectedTab === 'definitions') selectedTab = 'relationships';
	});

	$effect(() => {
		if (!controller.isAnswered('opportunities') || !controller.isAnswered('companyBaseCurrency')) return;
		if (!isViewCurrencyAvailable()) return;
		void crmViewCurrency.follow(companyBaseCurrency, opportunityCurrencies);
	});

	$effect(() => {
		if (selectedPipeline !== 'all' && !controller.pipelines.some((pipeline) => pipeline.pipeline === selectedPipeline)) {
			selectedPipeline = 'all';
		}
		selectedOrganizationID ??= controller.organizations[0]?.id ?? null;
		selectedContactID ??= controller.contacts[0]?.id ?? null;
		selectedOpportunityID ??= controller.opportunities[0]?.id ?? null;
		selectedActivityID ??= controller.activities[0]?.id ?? null;
	});

	let filteredOrganizations = $derived(controller.organizations.filter((organization) => {
		if (!organizationMatchesFacets(organization, relationshipFacets, currentCRMDate())) return false;
		return relationshipView === 'all' || organization.ownerPersonID === controller.currentOwnerPersonID;
	}));
	let filteredActivities = $derived(
		activityView === 'all' ? controller.activities : controller.activities.filter((activity) => activity.kind === activityView)
	);
	let pipelineOpportunities = $derived(controller.opportunities.filter((opportunity) => {
		if (selectedPipeline !== 'all' && (opportunity.pipeline ?? opportunity.kind) !== selectedPipeline) return false;
		return selectedStage === 'all' || opportunity.stage === selectedStage;
	}));
	let selectedOrganization = $derived(selectedOrganizationID ? findOrganizationByID(controller.organizations, selectedOrganizationID) : undefined);
	let selectedContact = $derived(selectedContactID ? controller.contacts.find((contact) => contact.id === selectedContactID) : undefined);
	let selectedOpportunity = $derived(selectedOpportunityID ? controller.opportunities.find((opportunity) => opportunity.id === selectedOpportunityID) : undefined);
	let selectedActivity = $derived(selectedActivityID ? controller.activities.find((activity) => activity.id === selectedActivityID) : undefined);
	let opportunityCurrencies = $derived([...new Set(controller.opportunities.flatMap((opportunity) => (opportunity.amount ? [opportunity.amount.currency] : [])))]);
	let activityTaskDefinitions = $derived<TaskDefinitions>({
		categories: controller.taskVocabulary.businesses?.map((entry) => entry.name) ?? [],
		categoryColors: Object.fromEntries(
			(controller.taskVocabulary.businesses ?? []).flatMap((entry) =>
				entry.color ? [[entry.name, entry.color]] : []
			)
		),
		types: controller.taskVocabulary.types?.map((entry) => entry.name) ?? [],
		typeColors: Object.fromEntries(
			(controller.taskVocabulary.types ?? []).flatMap((entry) => (entry.color ? [[entry.name, entry.color]] : []))
		),
		sizes: []
	});

	let kpiCards = $derived(buildCRMKPICards(currencyCatalogue, controller.organizations, controller.opportunities, controller.nextActions, controller.pipelines, controller.stages, text, undefined, currentLocale.value, crmViewCurrency, { isAnswered: controller.isAnswered, isAmountPending }));
	const canCreate = $derived(controller.hasData && controller.isDirectoryReady);

	function isAmountPending(totals: CRMMoneyTotals): boolean {
		if (!controller.isAnswered('opportunities') || !controller.isAnswered('currencyCatalogue') || !controller.isAnswered('companyBaseCurrency')) return true;
		if (!isViewCurrencyAvailable() || !crmViewCurrency.isAwaitingFirstRates) return false;
		return Object.keys(totals).some((currency) => currency !== companyBaseCurrency);
	}

	function openOrganization(organizationID: string): void {
		selectedOrganizationID = organizationID;
		isOrganizationSheetOpen = true;
	}

	function openOrganizationEdit(organizationID: string): void {
		selectedOrganizationID = organizationID;
		isOrganizationSheetOpen = false;
		isRelationshipEditOpen = true;
	}

	function openOpportunityEdit(opportunityID: string): void {
		selectedOpportunityID = opportunityID;
		requestedOpportunityStage = undefined;
		isOpportunityEditOpen = true;
	}

	function openContactEdit(contactID: string): void {
		selectedContactID = contactID;
		isContactEditOpen = true;
	}

	function openRelationshipContactEdit(contactID: string): void {
		isRelationshipEditOpen = false;
		openContactEdit(contactID);
	}

	function openRelationshipContactCreate(organizationID: string): void {
		isRelationshipEditOpen = false;
		createKind = 'contact';
		createOrganizationID = organizationID;
		isRecordSheetOpen = true;
	}

	function openActivityEdit(activityID: string): void {
		selectedActivityID = activityID;
		isActivityEditOpen = true;
	}

	function openCreateSheet(kind: CRMRecordKind): void {
		createKind = kind;
		createOrganizationID = '';
		isRecordSheetOpen = true;
	}

	function selectPipeline(value: string): void {
		selectedPipeline = value as PipelineFilter;
	}

	async function handleCreate(draft: CRMCreateDraft): Promise<void> {
		await controller.create(draft);
		selectedTab = draft.kind === 'relationship' ? 'relationships' : draft.kind === 'contact' ? 'contacts' : draft.kind === 'progress' ? 'pipeline' : 'activities';
		feedbackMessage = text.savedToService;
	}

	async function saveOrganization(organization: CRMOrganization): Promise<void> {
		await controller.saveOrganization(organization);
		feedbackMessage = text.savedToService;
	}

	async function archiveOrganization(organizationID: string): Promise<void> {
		await controller.archiveOrganization(organizationID);
		isRelationshipEditOpen = false;
		feedbackMessage = text.archivedFromService;
	}

	async function saveContact(contact: CRMContact): Promise<void> {
		await controller.saveContact(contact);
		feedbackMessage = text.savedToService;
	}

	async function saveOpportunity(opportunity: CRMOpportunity): Promise<void> {
		await controller.saveOpportunity(opportunity);
		feedbackMessage = text.savedToService;
	}

	async function archiveOpportunity(opportunityID: string): Promise<void> {
		await controller.archiveOpportunity(opportunityID);
		isOpportunityEditOpen = false;
		feedbackMessage = text.archivedFromService;
	}

	async function saveActivity(activity: CRMActivity, draft: CRMActivityEditDraft): Promise<void> {
		await controller.saveActivity(activity, draft);
		feedbackMessage = text.savedToService;
	}

	function moveOpportunity(request: CRMPipelineBoardMoveRequest): void {
		const outcome = controller.stages.find((stage) => stage.stage === request.targetStage)?.outcome;
		if (outcome === 'won' || outcome === 'lost') {
			selectedOpportunityID = request.opportunityID;
			requestedOpportunityStage = request.targetStage;
			isOpportunityEditOpen = true;
			return;
		}
		void controller.moveOpportunity(request)
			.then(() => {
				feedbackMessage = text.savedToService;
			})
			.catch(() => {
				feedbackMessage = '';
			});
	}
</script>

<svelte:head><title>{text.pageTitle}</title></svelte:head>

{#snippet pendingLines()}
	<div class="grid gap-3 py-2" aria-hidden="true">
		<Skeleton class="h-4 w-1/2" />
		<Skeleton class="h-4 w-2/3" />
		<Skeleton class="h-4 w-1/3" />
	</div>
{/snippet}

<main data-crm-ready={controller.hasData && !controller.permissionDenied} class="grid min-h-full w-full content-start gap-2 px-4 pt-2 pb-6 sm:gap-4 sm:pt-6 md:px-8">
	{#if feedbackMessage}
		<div role="status" class="flex items-center gap-2 rounded-md border bg-muted/40 px-3 py-2 text-sm"><CheckCircle2Icon class="size-4 text-primary" /><span>{feedbackMessage}</span><Button type="button" variant="ghost" size="icon-sm" class="ml-auto" aria-label={text.cancel} onclick={() => (feedbackMessage = '')}><XIcon /></Button></div>
	{/if}
	{#if controller.errorMessage}
		<div role="alert" class="flex flex-wrap items-center gap-3 rounded-md border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
			<AlertCircleIcon class="size-4" /><span class="flex-1">{controller.errorMessage}</span>
			<Button type="button" variant="outline" size="sm" onclick={() => controller.load(page.data.session?.email ?? '')}>{text.retry}</Button>
		</div>
	{/if}

	{#if (controller.isLoading || controller.hasData) && !controller.permissionDenied}
		{#if controller.isLoading}<span role="status" aria-busy="true" class="sr-only" data-testid="crm-loading-skeleton">{text.loading}</span>{/if}
		{#if controller.directoryErrorMessage}
			<div role="alert" class="flex items-center gap-2 text-sm text-destructive"><AlertCircleIcon class="size-4" />{controller.directoryErrorMessage}<Button variant="outline" size="sm" onclick={() => controller.retryDirectory()}>{text.retry}</Button></div>
		{/if}
		<Collapsible.Root class="min-w-0" data-crm-metrics open={!isMobile.current || showsMetrics} onOpenChange={(open) => showsMetrics = open}>
			<Collapsible.Trigger class="flex min-h-11 w-full items-center gap-1 text-sm font-medium sm:hidden">{text.metricsOverview}<ChevronDownIcon class="size-4 text-muted-foreground transition-transform {showsMetrics ? 'rotate-180' : ''}" aria-hidden="true" /></Collapsible.Trigger>
			<Collapsible.Content class={showsMetrics ? undefined : 'max-sm:hidden'}>
			<Card.Root class="grid min-w-0 grid-cols-2 gap-px bg-border py-0 lg:grid-cols-4">
				{#each kpiCards as card (card.id)}<CRMKPICell {card} />{/each}
			</Card.Root>
			{#if isRoleKnown && !isAdmin}<p class="mt-2 text-xs text-muted-foreground" data-crm-totals-scope>{text.totalsCountVisibleDeals}</p>{/if}
			</Collapsible.Content>
		</Collapsible.Root>

		<UnderlineTabs.Root bind:value={selectedTab} class="min-w-0 gap-3">
			<UnderlineTabs.List class="max-w-full overflow-x-auto">{#each tabItems as tab (tab.value)}<UnderlineTabs.Trigger value={tab.value} onpointerenter={() => preloadCRMTab(tab.value)} onfocus={() => preloadCRMTab(tab.value)}>{tab.label}</UnderlineTabs.Trigger>{/each}</UnderlineTabs.List>

			<UnderlineTabs.Content value="relationships" class="grid min-w-0 gap-3 pb-24">
				<div class="flex min-w-0 flex-wrap items-center gap-2">
					<Tabs.Root value={relationshipView} onValueChange={(value) => (relationshipView = value as RelationshipView)} aria-label={text.relationships}><Tabs.List><Tabs.Trigger value="all">{text.allRelationships}</Tabs.Trigger><Tabs.Trigger value="mine" disabled={!controller.isDirectoryReady}>{text.myRelationships}</Tabs.Trigger></Tabs.List></Tabs.Root>
					<CRMMoreMenu {text} class="ml-auto max-sm:order-1 sm:order-last" disabled={!controller.hasData} onExport={() => openExport('relationships')} onImport={() => openImport('organization')} />
					<Button type="button" class="max-sm:order-1 sm:order-last" disabled={!canCreate} onclick={() => openCreateSheet('relationship')}><PlusIcon data-icon="inline-start" />{text.newRelationship}</Button>
					<Collapsible.Root class="contents" open={!isMobile.current || showsRelationshipFilters} onOpenChange={(open) => showsRelationshipFilters = open}>
						<Collapsible.Trigger class="sm:hidden">{#snippet child({ props })}<Button {...props} variant="outline" class="gap-1" aria-label={relationshipFilterLabel}><FilterIcon class="size-4" />{#if relationshipFacetCount > 0}<span class="tabular-nums" aria-hidden="true">{relationshipFacetCount}</span>{/if}</Button>{/snippet}</Collapsible.Trigger>
						<Collapsible.Content class={['flex w-full min-w-0 flex-wrap gap-2 max-sm:order-2 sm:contents', !showsRelationshipFilters && 'max-sm:hidden']}>
					<FilterCombobox bind:value={selectedStatus} options={statusFilterOptions} label={text.status} clearValue="all" searchable={false} class="w-auto" />
					<FilterCombobox bind:value={selectedType} options={typeFilterOptions} label={text.type} clearValue="all" searchable={false} disabled={!controller.isAnswered('vocabulary')} class="w-auto" />
					<FilterCombobox bind:value={selectedImportance} options={importanceFilterOptions} label={text.importance} clearValue="all" searchable={false} class="w-auto" />
					<FilterCombobox bind:value={selectedLastContact} options={lastContactFilterOptions} label={text.lastContact} clearValue="all" searchable={false} disabled={!controller.isAnswered('activities')} class="w-auto" />
					<CRMViewCurrencySelect {text} {currencyCatalogue} {companyBaseCurrency} sourceCurrencies={opportunityCurrencies} />
					{#if hasRelationshipFacets}
						<Button type="button" variant="ghost" onclick={resetRelationshipFacets}>{text.resetFilters}</Button>
					{/if}
						</Collapsible.Content>
					</Collapsible.Root>
				</div>
				<CRMRelationshipTable organizations={filteredOrganizations} contacts={controller.contacts} {organizationTypeDefinitions} {currencyCatalogue} {text} emptyLabel={hasRelationshipFacets || relationshipView !== 'all' ? text.noOrganizations : text.organizationsEmpty} isAnswered={controller.isAnswered} areContactsUnread={controller.areContactsUnread} {isAmountPending} openOrganization={controller.hasData ? openOrganization : undefined} />
			</UnderlineTabs.Content>

			<UnderlineTabs.Content value="contacts" class="grid min-w-0 gap-3 pb-24">
				<div class="flex min-w-0 flex-wrap items-center gap-2">
					<CRMMoreMenu {text} class="ml-auto" disabled={!controller.hasData} onExport={() => openExport('contacts')} onImport={() => openImport('contact')} />
					<Button type="button" disabled={!canCreate} onclick={() => openCreateSheet('contact')}><PlusIcon data-icon="inline-start" />{text.newContact}</Button>
				</div>
				<CRMContactTable contacts={controller.contacts} organizations={controller.organizations} people={controller.people} {text} isAnswered={controller.isAnswered} areContactsUnread={controller.areContactsUnread} onEdit={controller.hasData ? openContactEdit : undefined} />
			</UnderlineTabs.Content>

			<UnderlineTabs.Content value="pipeline" class="grid min-w-0 gap-3 pb-24">
				{#if controller.hasData}
				<div class="flex min-w-0 flex-wrap items-center gap-2">
					<Tabs.Root bind:value={pipelineView} aria-label={text.pipeline}><Tabs.List><Tabs.Trigger value="table">{text.tableView}</Tabs.Trigger><Tabs.Trigger value="board">{text.boardView}</Tabs.Trigger></Tabs.List></Tabs.Root>
					<div class="flex w-full min-w-0 flex-wrap items-center gap-2 max-sm:order-last sm:contents">
						<FilterCombobox value={selectedPipeline} options={pipelineFilterOptions} label={text.progressKind} clearValue="all" onSelect={selectPipeline} searchable={false} class="w-auto" />
						<FilterCombobox bind:value={selectedStage} options={stageFilterOptions} label={text.stage} clearValue="all" searchable={false} class="w-auto">
							{#snippet optionContent(option)}
								{@const StageIcon = dealStageIcon(option.value)}
								<StageIcon class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
								<span class="min-w-0 truncate">{option.label}</span>
							{/snippet}
							{#snippet selectedContent(option)}
								{@const StageIcon = dealStageIcon(option.value)}
								<StageIcon class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
								<span class="truncate">{text.stage}: {option.label}</span>
							{/snippet}
						</FilterCombobox>
						<CRMViewCurrencySelect {text} {currencyCatalogue} {companyBaseCurrency} sourceCurrencies={opportunityCurrencies} />
						{#if hasPipelineFacets}
							<Button type="button" variant="ghost" onclick={resetPipelineFacets}>{text.resetFilters}</Button>
						{/if}
					</div>
					<CRMMoreMenu {text} class="ml-auto" onExport={() => openExport('pipeline')} />
					<Button type="button" disabled={!controller.isDirectoryReady} onclick={() => openCreateSheet('progress')}><PlusIcon data-icon="inline-start" />{text.newOpportunity}</Button>
				</div>
				{#if pipelineView === 'table'}
					<CRMProgressTable opportunities={pipelineOpportunities} organizations={controller.organizations} pipelines={controller.pipelines} nextActions={controller.nextActions} stages={controller.stages} {text} emptyLabel={hasPipelineFacets ? text.noMatchingProgress : text.progressEmpty} onEdit={openOpportunityEdit} />
				{:else}
					<CRMPipelineBoard opportunities={pipelineOpportunities} organizations={controller.organizations} pipelines={controller.pipelines} nextActions={controller.nextActions} stages={controller.stages} {text} onMove={moveOpportunity} onEdit={openOpportunityEdit} />
				{/if}
				{:else}{@render pendingLines()}{/if}
			</UnderlineTabs.Content>

			<UnderlineTabs.Content value="activities" class="grid min-w-0 gap-3 pb-24">
				{#if controller.hasData}
				<div class="flex min-w-0 flex-wrap items-center gap-2">
					<FilterCombobox bind:value={activityView} options={activityKindFilterOptions} label={text.activityKind} clearValue="all" searchable={false} class="w-auto" />
					{#if activityView !== 'all'}
						<Button type="button" variant="ghost" onclick={() => (activityView = 'all')}>{text.resetFilters}</Button>
					{/if}
					<CRMMoreMenu {text} class="ml-auto" onExport={() => openExport('activities')} />
					<Button type="button" disabled={!controller.isDirectoryReady} onclick={() => openCreateSheet('activity')}><PlusIcon data-icon="inline-start" />{text.logActivity}</Button>
				</div>
				<CRMActivityTable activities={filteredActivities} organizations={controller.organizations} opportunities={controller.opportunities} people={controller.people} taskDefinitions={activityTaskDefinitions} {text} emptyLabel={activityView !== 'all' ? text.noActivities : text.activitiesEmpty} onEdit={openActivityEdit} />
				{:else}{@render pendingLines()}{/if}
			</UnderlineTabs.Content>

			<UnderlineTabs.Content value="reports" class="min-w-0 pb-24">
				{#if !controller.hasData}{@render pendingLines()}
				{:else if selectedTab === 'reports'}
					<LazyComponentView
						loader={crmReportDashboard}
						props={{
							organizations: controller.organizations,
							opportunities: controller.opportunities,
							pipelines: controller.pipelines,
							nextActions: controller.nextActions,
							stages: controller.stages,
							currencyCatalogue,
							companyBaseCurrency,
							sourceCurrencies: opportunityCurrencies,
							text,
							onOpenOrganization: openOrganization
						}}
					>
						{#snippet fallback()}<span role="status" aria-busy="true" class="sr-only">{text.loading}</span>{@render pendingLines()}{/snippet}
					</LazyComponentView>
				{/if}
			</UnderlineTabs.Content>
			<UnderlineTabs.Content value="definitions" class="min-w-0 pb-24">
				{#if !controller.hasData}{@render pendingLines()}
				{:else if selectedTab === 'definitions'}
					<LazyComponentView
						loader={crmDefinitionsEditor}
						props={{
							vocabulary: controller.vocabulary,
							isSaving: controller.isSaving,
							text: text.definitions,
							onSave: (vocabulary) => controller.saveVocabulary(vocabulary)
						}}
					>
						{#snippet fallback()}<span role="status" aria-busy="true" class="sr-only">{text.loading}</span>{@render pendingLines()}{/snippet}
					</LazyComponentView>
				{/if}
			</UnderlineTabs.Content>
		</UnderlineTabs.Root>
	{/if}
</main>

{#if controller.hasData && !controller.permissionDenied}
<CRMRelationshipDetailSheet bind:open={isOrganizationSheetOpen} organization={selectedOrganization} contacts={controller.contacts} areContactsUnread={controller.areContactsUnread} opportunities={controller.opportunities} activities={controller.activities} stages={controller.stages} {organizationTypeDefinitions} {currencyCatalogue} {text} onEdit={openOrganizationEdit} />
<CRMExportDialog bind:open={isExportOpen} initialTab={exportTab} source={exportSource} />
<CRMImportDialog bind:open={isImportOpen} kind={importKind} onImported={() => controller.reload(['organizations', 'contacts'])} />
<CRMContactEditSheet bind:open={isContactEditOpen} contact={selectedContact} organizations={controller.organizations} opportunities={controller.opportunities} {text} onSave={saveContact} />
<CRMRelationshipEditSheet isDirectoryReady={controller.isDirectoryReady} bind:open={isRelationshipEditOpen} organization={selectedOrganization} contacts={controller.contacts} organizationTypeOptions={controller.organizationTypeOptions} {organizationTypeDefinitions} people={controller.people} groups={controller.groups} {text} onSave={saveOrganization} onArchive={archiveOrganization} onEditContact={openRelationshipContactEdit} onCreateContact={openRelationshipContactCreate} />
<CRMOpportunityEditSheet isDirectoryReady={controller.isDirectoryReady} {currencyCatalogue} {companyBaseCurrency} bind:open={isOpportunityEditOpen} opportunity={selectedOpportunity} organizations={controller.organizations} contacts={controller.contacts} pipelines={controller.pipelines} stages={controller.stages} businessOptions={controller.businessOptions} people={controller.people} groups={controller.groups} requestedStage={requestedOpportunityStage} {text} onSave={saveOpportunity} onArchive={archiveOpportunity} />
<CRMActivityDetailSheet isDirectoryReady={controller.isDirectoryReady} bind:open={isActivityEditOpen} activity={selectedActivity} organizations={controller.organizations} opportunities={controller.opportunities} contacts={controller.contacts} businessOptions={controller.businessOptions} activityKindOptions={controller.activityKindOptions} people={controller.people} groups={controller.groups} {text} onSave={saveActivity} />
{#if controller.isDirectoryReady}
<CRMRecordSheet {currencyCatalogue} {companyBaseCurrency} bind:open={isRecordSheetOpen} initialKind={createKind} initialOrganizationID={createOrganizationID} organizations={controller.organizations} contacts={controller.contacts} opportunities={controller.opportunities} pipelines={controller.pipelines} stages={controller.stages} businessOptions={controller.businessOptions} organizationTypeOptions={controller.organizationTypeOptions} {organizationTypeDefinitions} activityKindOptions={controller.activityKindOptions} defaultOwnerPersonID={controller.currentOwnerPersonID} people={controller.people} groups={controller.groups} {text} onCreate={handleCreate} />
{/if}
{/if}
