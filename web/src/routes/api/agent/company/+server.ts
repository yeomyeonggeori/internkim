import { json } from '@sveltejs/kit';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { RequestHandler } from './$types';
import { callingAgent, environmentOf } from '$lib/server/agent-request';
import { modelDataPolicyOf } from '$lib/server/public-api/record/model-data-policy';

type ModelRuleRow = {
	id: string;
	name: string;
	matcher: string;
	pattern: string | null;
	description: string | null;
	action: string;
};

type HostModelRule = {
	id: string;
	name: string;
	matcher: string;
	pattern?: string;
	description?: string;
	action: string;
};

export const GET: RequestHandler = async ({ request, platform }) => {
	const { client, companyID } = await callingAgent(request, environmentOf(platform));

	const [companyRead, modelRulesRead] = await Promise.all([
		client.from('company').select('name, profile_image, timezone, locale, rules').eq('id', companyID).maybeSingle(),
		modelRulesOf(client, companyID)
	]);
	const queryError = companyRead.error ?? modelRulesRead.error;
	if (queryError) return json({ error: queryError.message }, { status: 502 });
	const data = companyRead.data;
	if (!data) return json({ company: null });

	return json({
		company: {
			name: data.name,
			profileImage: data.profile_image ?? '',
			timezone: data.timezone ?? '',
			locale: data.locale ?? '',
			modelRules: (modelRulesRead.data ?? []).map(hostModelRule),
			modelDataPolicy: modelDataPolicyOf(data.rules)
		}
	});
};

function modelRulesOf(client: SupabaseClient, companyID: string) {
	return client
		.from('company_model_rule')
		.select('id, name, matcher, pattern, description, action')
		.eq('company_id', companyID)
		.order('name')
		.returns<ModelRuleRow[]>();
}

function hostModelRule(row: ModelRuleRow): HostModelRule {
	return {
		id: row.id,
		name: row.name,
		matcher: row.matcher,
		...(row.pattern === null ? {} : { pattern: row.pattern }),
		...(row.description === null ? {} : { description: row.description }),
		action: row.action
	};
}
