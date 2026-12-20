import { error, type RequestEvent } from '@sveltejs/kit';
import { z } from 'zod';
import { bearerTokenOf, callingAgent, callingAgentAlongside, environmentOf, type Environment } from '../agent-request';
import { isPersonalAccessToken } from '../control-plane';
import { callingMember, refuseUnlessTheCallerWrites, type CallingMember } from '../member-request';
import {
	chargedAnswer,
	modelCallAdmissionOf,
	refuseUnlessAdmitted,
	type BackgroundWork,
	type ModelCallAdmission,
	type ModelCallPayer
} from './model-call-charge';
import { dollarsPerCreditOf } from './model-call-cost';
import { openRouterGenerationCost } from './generation-cost';
import { answeredInDialect, type ErrorDialect } from './model-call-refusal';
import type { ModelDataPolicy } from '$lib/model-data-policy';
import { modelDataPolicyOf } from '../public-api/record/model-data-policy';
import { routedWithinDataPolicy } from './inference-providers';
import { openRouterModelOf } from './model-name';

export const requesterEmailHeader = 'x-internkim-requester-email';

const openRouterOrigin = 'https://openrouter.ai';
const modelListPath = '/api/v1/models';
const headersCarriedToOpenRouter = ['anthropic-version', 'anthropic-beta'];
const anthropicAPIKeyHeader = 'x-api-key';

export type ModelRoute = { upstreamPath: string; asksForUsage: boolean; errorDialect: ErrorDialect };

export const modelRoutes = {
	chatCompletions: { upstreamPath: '/api/v1/chat/completions', asksForUsage: true, errorDialect: 'openai' },
	decisions: { upstreamPath: '/api/alpha/decisions', asksForUsage: true, errorDialect: 'openai' },
	messages: { upstreamPath: '/api/v1/messages', asksForUsage: false, errorDialect: 'anthropic' },
	responses: { upstreamPath: '/api/v1/responses', asksForUsage: false, errorDialect: 'openai' }
} satisfies Record<string, ModelRoute>;

type ModelCallEvent = Pick<RequestEvent, 'request' | 'platform'>;

const askedModelCallSchema = z.record(z.string(), z.unknown());

type AskedModelCall = z.infer<typeof askedModelCallSchema>;

export function modelCallAnswered(event: ModelCallEvent, route: ModelRoute): Promise<Response> {
	return answeredInDialect(route.errorDialect, () => paidModelCallAnswered(requestBearingItsAPIKey(event.request), event.platform, route));
}

export function modelListAnswered(event: ModelCallEvent): Promise<Response> {
	return answeredInDialect('openai', () => modelListOf(requestBearingItsAPIKey(event.request), event.platform));
}

function requestBearingItsAPIKey(request: Request): Request {
	const apiKey = request.headers.get(anthropicAPIKeyHeader);
	if (!apiKey || request.headers.has('authorization')) return request;
	const headers = new Headers(request.headers);
	headers.set('authorization', `Bearer ${apiKey}`);
	return new Request(request, { headers });
}

async function paidModelCallAnswered(request: Request, platform: App.Platform | undefined, route: ModelRoute): Promise<Response> {
	const environment = environmentOf(platform);
	const admissionStartedAt = Date.now();
	const { payer, admission } = await admittedModelCall(request, environment);
	const openRouterKey = openRouterKeyOf(environment);
	const dollarsPerCredit = dollarsPerCreditIn(environment);
	const asked = await askedModelCallOf(request);

	const upstreamStartedAt = Date.now();
	const upstream = await fetch(openRouterOrigin + route.upstreamPath, {
		method: 'POST',
		headers: openRouterHeadersOf(request, openRouterKey),
		body: JSON.stringify(bodyForOpenRouter(asked, route, modelDataPolicyOf(admission.companyRules)))
	});
	const answeredAt = Date.now();
	const answered = await chargedAnswer(upstream, { payer, dollarsPerCredit, costOfGeneration: openRouterGenerationCost(openRouterKey) }, backgroundWorkOf(platform));
	answered.headers.append('Server-Timing', `admission;dur=${upstreamStartedAt - admissionStartedAt}, upstream;dur=${answeredAt - upstreamStartedAt}`);
	return answered;
}

async function modelListOf(request: Request, platform: App.Platform | undefined): Promise<Response> {
	const environment = environmentOf(platform);
	await callerOfModelCall(request, environment);
	const listed = await fetch(openRouterOrigin + modelListPath, {
		headers: { Authorization: `Bearer ${openRouterKeyOf(environment)}` }
	});
	return new Response(listed.body, { status: listed.status, headers: { 'Content-Type': 'application/json' } });
}

type AdmittedModelCall = { payer: ModelCallPayer; admission: ModelCallAdmission };

async function callerOfModelCall(request: Request, environment: Environment): Promise<void> {
	if (!isPersonalAccessToken(bearerTokenOf(request))) {
		await callingAgent(request, environment);
		return;
	}
	refuseUnlessTheCallerWrites(await callingMember(request, environment));
}

async function admittedModelCall(request: Request, environment: Environment): Promise<AdmittedModelCall> {
	const admitted = isPersonalAccessToken(bearerTokenOf(request))
		? await admittedMemberCall(await callingMember(request, environment))
		: await admittedAgentCall(request, environment);
	refuseUnlessAdmitted(admitted.admission);
	return admitted;
}

async function admittedMemberCall(member: CallingMember): Promise<AdmittedModelCall> {
	refuseUnlessTheCallerWrites(member);
	const admission = await modelCallAdmissionOf(member.record, member.companyID, { memberID: member.memberID, requesterEmail: '' });
	return { payer: { record: member.record, companyID: member.companyID, memberID: member.memberID }, admission };
}

async function admittedAgentCall(request: Request, environment: Environment): Promise<AdmittedModelCall> {
	const requesterEmail = (request.headers.get(requesterEmailHeader) ?? '').trim();
	const { agent, read: admission } = await callingAgentAlongside(request, environment, (calling) =>
		modelCallAdmissionOf(calling.client, calling.companyID, { memberID: null, requesterEmail })
	);
	if (requesterEmail !== '' && admission.memberID === null) {
		console.warn(JSON.stringify({ event: 'model_gateway.requester_not_a_member', companyID: agent.companyID }));
	}
	return { payer: { record: agent.client, companyID: agent.companyID, memberID: admission.memberID }, admission };
}

function openRouterKeyOf(environment: Environment): string {
	const openRouterKey = environment.OPENROUTER_API_KEY ?? '';
	if (!openRouterKey) error(402, 'this deployment holds no OpenRouter key, so it sells no model calls');
	return openRouterKey;
}

function dollarsPerCreditIn(environment: Environment): number {
	const dollarsPerCredit = dollarsPerCreditOf(environment.MODEL_CREDIT_DOLLARS);
	if (dollarsPerCredit === null) error(402, 'this deployment prices no credit in MODEL_CREDIT_DOLLARS, so it sells no model calls');
	return dollarsPerCredit;
}

async function askedModelCallOf(request: Request): Promise<AskedModelCall> {
	const asked = askedModelCallSchema.safeParse(await request.json().catch(() => null));
	if (!asked.success) error(400, 'a model call carries a json object');
	return asked.data;
}

function bodyForOpenRouter(asked: AskedModelCall, route: ModelRoute, dataPolicy: ModelDataPolicy): AskedModelCall {
	const model = typeof asked.model === 'string' ? openRouterModelOf(asked.model) : asked.model;
	const routed = routedWithinDataPolicy({ ...asked, model }, dataPolicy);
	return route.asksForUsage ? { ...routed, usage: { include: true } } : routed;
}


function openRouterHeadersOf(request: Request, openRouterKey: string): Record<string, string> {
	const carried = headersCarriedToOpenRouter.flatMap((name) => {
		const value = request.headers.get(name);
		return value ? [[name, value]] : [];
	});
	return { ...Object.fromEntries(carried), Authorization: `Bearer ${openRouterKey}`, 'Content-Type': 'application/json' };
}

function backgroundWorkOf(platform: App.Platform | undefined): BackgroundWork | undefined {
	const context = platform?.context;
	return context ? (work) => context.waitUntil(work) : undefined;
}
