import { invokeTool, ToolRefused } from '$lib/public-api-call';
import { CRMApiError } from './crm-error';
import { taskStatus } from '$lib/task/central-task';
import { crmPipelinesOf } from './crm-mappers';
import type {
	CRMOrganizationPayload,
	CRMOrganizationResponse,
	CRMActivityPayload,
	CRMActivityResponse,
	CRMContactPayload,
	CRMContactResponse,
	CRMDataResponse,
	CRMOpportunityPayload,
	CRMOpportunityResponse,
	CRMPositionPayload,
	CRMTransitionPayload,
	CRMVocabulary
} from './crm-api-types';
import {
	activityResponseOf,
	contactResponseOf,
	opportunityResponseOf,
	organizationResponseOf,
	type CRMActivityListToolResult,
	type CRMActivityToolResult,
	type CRMContactListToolResult,
	type CRMContactToolResult,
	type CRMOpportunityListToolResult,
	type CRMOpportunityToolResult,
	type CRMOrganizationListToolResult,
	type CRMOrganizationToolResult,
	type CRMVocabularyToolResult
} from './crm-tool-mappers';

export type CRMReadPart = 'organizations' | 'contacts' | 'opportunities' | 'activities' | 'vocabulary';

export async function loadSupabaseCRMData(
	previous?: CRMDataResponse,
	changed?: readonly CRMReadPart[],
	onFirstPaint?: (partial: CRMDataResponse) => void
): Promise<CRMDataResponse> {
	const organizationsPromise =
		previous && changed && !changed.includes('organizations')
			? Promise.resolve(previous.organizations)
			: callTool<CRMOrganizationListToolResult>('crm_organization_list', {}).then((answer) =>
					answer.organizations.map(organizationResponseOf)
				);
	const contactsPromise =
		previous && changed && !changed.includes('contacts')
			? Promise.resolve(previous.contacts)
			: callTool<CRMContactListToolResult>('crm_contact_list', {}).then((answer) =>
					answer.contacts.map(contactResponseOf)
				);
	const opportunitiesPromise =
		previous && changed && !changed.includes('opportunities')
			? Promise.resolve(previous.opportunities)
			: callTool<CRMOpportunityListToolResult>('crm_opportunity_list', {}).then((answer) =>
					answer.opportunities.map(opportunityResponseOf)
				);
	const activitiesPromise =
		previous && changed && !changed.includes('activities')
			? Promise.resolve({ activities: previous.activities, taskVocabulary: previous.taskVocabulary })
			: callTool<CRMActivityListToolResult>('crm_activity_list', {}).then((answer) => ({
					activities: answer.activities.map(activityResponseOf),
					taskVocabulary: {
						businesses: answer.registeredLabels.businesses,
						types: answer.registeredLabels.types
					}
				}));
	const vocabularyPromise =
		previous && changed && !changed.includes('vocabulary')
			? Promise.resolve(previous.vocabulary)
			: callTool<CRMVocabularyToolResult>('crm_vocabulary_get', {}).then((answer) => ({
					organization_types: answer.organizationTypes,
					pipelines: answer.pipelines
				}));

	let settledAll = false;
	if (onFirstPaint) {
		void Promise.all([organizationsPromise, opportunitiesPromise, activitiesPromise, vocabularyPromise]).then(
			([organizations, opportunities, activities, vocabulary]) => {
				if (settledAll) return;
				onFirstPaint({
					organizations,
					contacts: previous?.contacts ?? [],
					opportunities,
					activities: activities.activities,
					pipelines: crmPipelinesOf(vocabulary),
					vocabulary,
					taskVocabulary: activities.taskVocabulary
				});
			},
			() => {}
		);
	}

	const [organizations, contacts, opportunities, activities, vocabulary] = await Promise.all([
		organizationsPromise,
		contactsPromise,
		opportunitiesPromise,
		activitiesPromise,
		vocabularyPromise
	]);
	settledAll = true;
	return {
		organizations,
		contacts,
		opportunities,
		activities: activities.activities,
		pipelines: crmPipelinesOf(vocabulary),
		vocabulary,
		taskVocabulary: activities.taskVocabulary
	};
}

export async function createSupabaseCRMOrganization(payload: CRMOrganizationPayload): Promise<CRMOrganizationResponse> {
	return organizationResponseOf(
		await callTool<CRMOrganizationToolResult>('crm_organization_add', organizationInput(payload))
	);
}

export async function updateSupabaseCRMOrganization(id: string, payload: CRMOrganizationPayload): Promise<CRMOrganizationResponse> {
	return organizationResponseOf(
		await callTool<CRMOrganizationToolResult>('crm_organization_update', {
			organizationHint: id,
			...organizationInput(payload)
		})
	);
}

export async function archiveSupabaseCRMOrganization(id: string): Promise<void> {
	await callTool('crm_organization_archive', { organizationHint: id });
}

export async function createSupabaseCRMContact(payload: CRMContactPayload): Promise<CRMContactResponse> {
	return contactResponseOf(await callTool<CRMContactToolResult>('crm_contact_add', contactInput(payload)));
}

export async function updateSupabaseCRMContact(id: string, payload: CRMContactPayload): Promise<CRMContactResponse> {
	return contactResponseOf(
		await callTool<CRMContactToolResult>('crm_contact_update', {
			contactHint: id,
			...contactInput(payload)
		})
	);
}

export async function archiveSupabaseCRMContact(id: string): Promise<void> {
	await callTool('crm_contact_archive', { contactHint: id });
}

export async function createSupabaseCRMOpportunity(payload: CRMOpportunityPayload): Promise<CRMOpportunityResponse> {
	const transition = requiredTransition(payload.transition);
	return opportunityResponseOf(
		await callTool<CRMOpportunityToolResult>('crm_opportunity_add', {
			...opportunityInput(payload),
			...(settlingStage(transition.stage) ? {} : { stage: transition.stage })
		})
	);
}

export async function updateSupabaseCRMOpportunity(id: string, payload: CRMOpportunityPayload): Promise<CRMOpportunityResponse> {
	const written = await callTool<CRMOpportunityToolResult>('crm_opportunity_update', {
		opportunityHint: id,
		...opportunityInput(payload)
	});
	if (!payload.transition || settlingStage(payload.transition.stage)) return opportunityResponseOf(written);
	return transitionSupabaseCRMOpportunity(id, payload.transition);
}

export async function archiveSupabaseCRMOpportunity(id: string): Promise<void> {
	await callTool('crm_opportunity_archive', { opportunityHint: id });
}

export async function transitionSupabaseCRMOpportunity(id: string, payload: CRMTransitionPayload): Promise<CRMOpportunityResponse> {
	return opportunityResponseOf(
		await callTool<CRMOpportunityToolResult>('crm_opportunity_move', {
			opportunityHint: id,
			stage: payload.stage,
			position: payload.stagePosition,
			closedAt: payload.occurredAt,
			...(payload.lostReason ? { reason: payload.lostReason } : {}),
			...(payload.finalAmount === null ? {} : { finalAmount: payload.finalAmount })
		})
	);
}

export async function positionSupabaseCRMOpportunity(id: string, payload: CRMPositionPayload): Promise<CRMOpportunityResponse> {
	return opportunityResponseOf(
		await callTool<CRMOpportunityToolResult>('crm_opportunity_move', {
			opportunityHint: id,
			position: payload.position
		})
	);
}

export async function createSupabaseCRMActivity(payload: CRMActivityPayload): Promise<CRMActivityResponse> {
	return activityResponseOf(await callTool<CRMActivityToolResult>('crm_activity_save', activityInput(payload)));
}

export async function updateSupabaseCRMActivity(id: string, payload: CRMActivityPayload): Promise<CRMActivityResponse> {
	return activityResponseOf(
		await callTool<CRMActivityToolResult>('crm_activity_save', {
			activityHint: id,
			...activityInput(payload)
		})
	);
}

export async function saveSupabaseCRMVocabulary(vocabulary: CRMVocabulary): Promise<void> {
	await callTool('crm_vocabulary_set', {
		organizationTypes: vocabulary.organization_types,
		pipelines: vocabulary.pipelines
	});
}

export async function callTool<Result>(name: string, input: Record<string, unknown>): Promise<Result> {
	try {
		return await invokeTool<Result>(name, input);
	} catch (refusal) {
		if (refusal instanceof ToolRefused) {
			throw new CRMApiError(refusal.message, refusal.status, refusal.errorCode ?? 'request_failed');
		}
		throw refusal;
	}
}

function organizationInput(payload: CRMOrganizationPayload): Record<string, unknown> {
	return {
		name: payload.name,
		status: payload.status,
		types: payload.types,
		tags: payload.tags,
		importance: payload.importance,
		ownerPersonHint: payload.ownerPersonID ?? '',
		address: payload.address ?? '',
		description: payload.description ?? ''
	};
}

function contactInput(payload: CRMContactPayload): Record<string, unknown> {
	return {
		name: payload.name,
		...(payload.organizationID ? { organizationHint: payload.organizationID } : {}),
		email: payload.email ?? '',
		phoneNumber: payload.phone ?? '',
		role: payload.title ?? '',
		department: payload.department ?? '',
		description: payload.description ?? ''
	};
}

function opportunityInput(payload: CRMOpportunityPayload): Record<string, unknown> {
	return {
		organizationHint: payload.organizationID,
		title: payload.name,
		pipeline: payload.pipeline,
		business: payload.business ?? '',
		importance: payload.importance,
		description: payload.description ?? '',
		ownerPersonHint: payload.ownerPersonID ?? '',
		contactHint: payload.contacts[0]?.contactID ?? '',
		expectedCloseDate: payload.dueAt ?? '',
		...(payload.amount === null ? {} : { amount: payload.amount })
	};
}

function activityInput(payload: CRMActivityPayload): Record<string, unknown> {
	return {
		organizationHint: payload.organizationID,
		opportunityHint: payload.opportunityID ?? '',
		contactHint: payload.contactID ?? '',
		title: payload.title,
		kind: payload.kind,
		business: payload.business ?? '',
		note: payload.content ?? '',
		status: payload.taskStatus || taskStatus.planned,
		participantPersonHints: payload.participantIDs,
		isEvent: payload.isEvent,
		isWholeDay: payload.isWholeDay,
		...(payload.startsAt ? { startsAt: payload.startsAt } : {}),
		...(payload.endsAt || payload.startsAt ? { endsAt: payload.endsAt || payload.startsAt } : {}),
		...(payload.isEvent && payload.location ? { location: payload.location } : {}),
		...(payload.isEvent && payload.notifyMinutesBefore !== null
			? { notifyMinutesBefore: payload.notifyMinutesBefore }
			: {})
	};
}

function settlingStage(stage: string): boolean {
	return stage === 'done' || stage === 'lost';
}

function requiredTransition(value: CRMTransitionPayload | undefined): CRMTransitionPayload {
	if (value) return value;
	throw new CRMApiError('진행 단계가 필요합니다.', 400, 'stage_required');
}
