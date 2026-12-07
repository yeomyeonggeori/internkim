import { invokeTool } from '$lib/public-api-call';
import type { ModelRule, ModelRuleAction, ModelRuleMatcher } from '$lib/model-rules/model-rule';

export type ModelRuleAddition = {
	name: string;
	matcher: ModelRuleMatcher;
	pattern?: string;
	description?: string;
	action: ModelRuleAction;
};

export type ModelRuleChange = Omit<ModelRuleAddition, 'matcher'>;

export async function fetchModelRules(): Promise<ModelRule[]> {
	const { rules } = await invokeTool<{ rules: ModelRule[] }>('company_model_rule_list', {});
	return rules;
}

export function addModelRule(addition: ModelRuleAddition): Promise<ModelRule> {
	return invokeTool<ModelRule>('company_model_rule_add', addition);
}

export function updateModelRule(ruleID: string, change: ModelRuleChange): Promise<ModelRule> {
	return invokeTool<ModelRule>('company_model_rule_update', { ruleHint: ruleID, ...change });
}

export async function deleteModelRule(ruleID: string): Promise<void> {
	await invokeTool<ModelRule>('company_model_rule_delete', { ruleHint: ruleID });
}
