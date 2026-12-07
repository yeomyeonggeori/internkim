import {
	ModelRuleAction,
	ModelRuleMatcher,
	type CompanyModelRuleAddInput,
	type CompanyModelRuleDeleteInput,
	type CompanyModelRuleListResult,
	type CompanyModelRuleResult,
	type CompanyModelRuleUpdateInput
} from '../catalog/model-rule';
import { modelRulePatternFault, modelRulePatternRefusal } from '$lib/model-rules/model-rule-pattern';
import { HintRefused } from './hint-resolution';
import { refuseUnlessTheRequesterAdministers } from './people-tools';
import type { RecordContext } from './company';
import { InputRefused, refusalOfPostgresError } from '../refusal';

type ModelRuleRow = {
	id: string;
	name: string;
	matcher: ModelRuleMatcher;
	pattern: string | null;
	description: string | null;
	action: ModelRuleAction;
	created_at: string;
	updated_at: string;
};

type ModelRuleShape = Pick<ModelRuleRow, 'matcher' | 'pattern' | 'description' | 'action'>;

const ruleColumns = 'id, name, matcher, pattern, description, action, created_at, updated_at';
const exactRuleID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const onlyAnAdministratorKeepsTheRules = 'only an administrator keeps the model rules';

export async function companyModelRuleList(context: RecordContext): Promise<CompanyModelRuleListResult> {
	refuseUnlessTheRequesterAdministers(context, 'reads the model rules');
	const { data, error } = await context.caller
		.from('company_model_rule')
		.select(ruleColumns)
		.eq('company_id', context.companyID)
		.order('name')
		.returns<ModelRuleRow[]>();
	if (error) throw refusalOfPostgresError(error, onlyAnAdministratorKeepsTheRules);
	const rules = (data ?? []).map(answeredRule);
	return { count: rules.length, rules };
}

export async function companyModelRuleAdd(
	context: RecordContext,
	input: CompanyModelRuleAddInput
): Promise<CompanyModelRuleResult> {
	refuseUnlessTheRequesterAdministers(context, 'adds a model rule');
	const shape = refusedUnlessWellShaped(shapeOfAddition(input));
	const { data, error } = await context.caller
		.from('company_model_rule')
		.insert({ company_id: context.companyID, name: input.name, ...shape })
		.select(ruleColumns)
		.single<ModelRuleRow>();
	if (error) throw refusalOfPostgresError(error, onlyAnAdministratorKeepsTheRules);
	return answeredRule(data);
}

export async function companyModelRuleUpdate(
	context: RecordContext,
	input: CompanyModelRuleUpdateInput
): Promise<CompanyModelRuleResult> {
	refuseUnlessTheRequesterAdministers(context, 'changes a model rule');
	const rule = await ruleOfHint(context, input.ruleHint);
	const shape = refusedUnlessWellShaped(shapeAfterUpdate(rule, input));
	const { data, error } = await context.caller
		.from('company_model_rule')
		.update({ name: input.name ?? rule.name, ...shape, updated_at: context.now.toISOString() })
		.eq('company_id', context.companyID)
		.eq('id', rule.id)
		.select(ruleColumns)
		.single<ModelRuleRow>();
	if (error) throw refusalOfPostgresError(error, onlyAnAdministratorKeepsTheRules);
	return answeredRule(data);
}

export async function companyModelRuleDelete(
	context: RecordContext,
	input: CompanyModelRuleDeleteInput
): Promise<CompanyModelRuleResult> {
	refuseUnlessTheRequesterAdministers(context, 'deletes a model rule');
	const rule = await ruleOfHint(context, input.ruleHint);
	const { error } = await context.caller
		.from('company_model_rule')
		.delete()
		.eq('company_id', context.companyID)
		.eq('id', rule.id);
	if (error) throw refusalOfPostgresError(error, onlyAnAdministratorKeepsTheRules);
	return answeredRule(rule);
}

function shapeOfAddition(input: CompanyModelRuleAddInput): ModelRuleShape {
	const action = input.action ?? (input.matcher === ModelRuleMatcher.Regex ? ModelRuleAction.Mask : undefined);
	if (!action) throw new InputRefused('a jev rule says whether it blocks a message or only logs it');
	return {
		matcher: input.matcher,
		pattern: input.pattern ?? null,
		description: input.description ?? null,
		action
	};
}

function shapeAfterUpdate(rule: ModelRuleRow, input: CompanyModelRuleUpdateInput): ModelRuleShape {
	return {
		matcher: rule.matcher,
		pattern: input.pattern ?? rule.pattern,
		description: input.description ?? rule.description,
		action: input.action ?? rule.action
	};
}

function refusedUnlessWellShaped(shape: ModelRuleShape): ModelRuleShape {
	if (shape.matcher === ModelRuleMatcher.Regex) return refusedUnlessARegexRule(shape);
	return refusedUnlessAJevRule(shape);
}

function refusedUnlessARegexRule(shape: ModelRuleShape): ModelRuleShape {
	if (shape.description !== null) throw new InputRefused('a regex rule carries a pattern, never a description');
	if (shape.action !== ModelRuleAction.Mask) throw new InputRefused('a regex rule only masks what its pattern matches');
	const fault = modelRulePatternFault(shape.pattern ?? '');
	if (fault) throw new InputRefused(modelRulePatternRefusal(fault));
	return shape;
}

function refusedUnlessAJevRule(shape: ModelRuleShape): ModelRuleShape {
	if (shape.pattern !== null) throw new InputRefused('a jev rule carries a description, never a pattern');
	if (shape.description === null) throw new InputRefused('a jev rule describes what a message must not carry');
	if (shape.action === ModelRuleAction.Mask) throw new InputRefused('a jev rule blocks a message or only logs it; masking is a regex rule\'s');
	return shape;
}

async function ruleOfHint(context: RecordContext, hint: string): Promise<ModelRuleRow> {
	const column = exactRuleID.test(hint) ? 'id' : 'name';
	const { data, error } = await context.caller
		.from('company_model_rule')
		.select(ruleColumns)
		.eq('company_id', context.companyID)
		.eq(column, hint)
		.maybeSingle<ModelRuleRow>();
	if (error) throw refusalOfPostgresError(error, onlyAnAdministratorKeepsTheRules);
	if (!data) throw new HintRefused('modelRule', hint, 'not_found', []);
	return data;
}

function answeredRule(row: ModelRuleRow): CompanyModelRuleResult {
	return {
		ruleID: row.id,
		name: row.name,
		matcher: row.matcher,
		pattern: row.pattern,
		description: row.description,
		action: row.action,
		createdAt: row.created_at,
		updatedAt: row.updated_at
	};
}
