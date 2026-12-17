import { error, type RequestEvent } from '@sveltejs/kit';
import { z } from 'zod';
import { bearerTokenOf, callingAgent, environmentOf, type CallingAgent, type Environment } from '../agent-request';
import { isCompanyComputerToken } from '../control-plane';
import { memberOfCompanyByEmail } from '../member-credential';
import { callingMember, refuseUnlessTheCallerWrites, type CallingMember } from '../member-request';
import { chargedAnswer, refuseUnlessCreditsPay, type BackgroundWork, type ModelCallPayer } from './model-call-charge';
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
	responses: { upstreamPath: '/api/v1/responses', asksForUsage: false, errorDialect: 'openai' },
	transcriptions: { upstreamPath: '/api/v1/audio/transcriptions', asksForUsage: false, errorDialect: 'openai' },
	speech: { upstreamPath: '/api/v1/audio/speech', asksForUsage: false, errorDialect: 'openai' }
} satisfies Record<string, ModelRoute>;

type ModelCallEvent = Pick<RequestEvent, 'request' | 'platform'>;

const askedModelCallSchema = z.record(z.string(), z.unknown());

export type AskedModelCall = z.infer<typeof askedModelCallSchema>;

export function modelCallAnswered(event: ModelCallEvent, route: ModelRoute): Promise<Response> {
	return answeredInDialect(route.errorDialect, async () => {
		const request = requestBearingItsAPIKey(event.request);
		return paidModelCallAnswered(request, event.platform, route, await askedModelCallOf(request));
	});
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

export async function paidModelCallAnswered(
	request: Request,
	platform: App.Platform | undefined,
	route: ModelRoute,
	asked: AskedModelCall
): Promise<Response> {
	const environment = environmentOf(platform);
	const payer = await payerOfModelCall(request, environment);
	const openRouterKey = openRouterKeyOf(environment);
	const dollarsPerCredit = dollarsPerCreditIn(environment);
	const [dataPolicy] = await Promise.all([modelDataPolicyOfPayer(payer), refuseUnlessCreditsPay(payer)]);

	const upstream = await fetch(openRouterOrigin + route.upstreamPath, {
		method: 'POST',
		headers: openRouterHeadersOf(request, openRouterKey),
		body: JSON.stringify(bodyForOpenRouter(asked, route, dataPolicy))
	});
	return chargedAnswer(upstream, { payer, dollarsPerCredit, costOfGeneration: openRouterGenerationCost(openRouterKey) }, backgroundWorkOf(platform));
}

async function modelListOf(request: Request, platform: App.Platform | undefined): Promise<Response> {
	const environment = environmentOf(platform);
	await payerOfModelCall(request, environment);
	const listed = await fetch(openRouterOrigin + modelListPath, {
		headers: { Authorization: `Bearer ${openRouterKeyOf(environment)}` }
	});
	return new Response(listed.body, { status: listed.status, headers: { 'Content-Type': 'application/json' } });
}

async function payerOfModelCall(request: Request, environment: Environment): Promise<ModelCallPayer> {
	if (isCompanyComputerToken(bearerTokenOf(request))) return agentPaying(request, await callingAgent(request, environment));
	return memberPaying(await callingMember(request, environment));
}

function memberPaying(member: CallingMember): ModelCallPayer {
	refuseUnlessTheCallerWrites(member);
	return { record: member.record, companyID: member.companyID, memberID: member.memberID };
}

async function agentPaying(request: Request, agent: CallingAgent): Promise<ModelCallPayer> {
	return { record: agent.client, companyID: agent.companyID, memberID: await requestingMember(request, agent) };
}

async function requestingMember(request: Request, agent: CallingAgent): Promise<string | null> {
	const email = (request.headers.get(requesterEmailHeader) ?? '').trim();
	if (email === '') return null;
	const memberID = await memberOfCompanyByEmail(agent.client, agent.companyID, email);
	if (memberID === null) {
		console.warn(JSON.stringify({ event: 'model_gateway.requester_not_a_member', companyID: agent.companyID }));
	}
	return memberID;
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

async function modelDataPolicyOfPayer(payer: ModelCallPayer): Promise<ModelDataPolicy> {
	const { data, error: readError } = await payer.record
		.from('company')
		.select('rules')
		.eq('id', payer.companyID)
		.maybeSingle<{ rules: Record<string, unknown> | null }>();
	if (readError) throw new Error(`the company's model data policy could not be read: ${readError.message}`);
	return modelDataPolicyOf(data?.rules ?? null);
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
