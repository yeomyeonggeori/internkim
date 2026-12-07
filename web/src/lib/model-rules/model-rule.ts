export enum ModelRuleMatcher {
	Regex = 'regex',
	Jev = 'jev'
}

export enum ModelRuleAction {
	Mask = 'mask',
	Block = 'block',
	Log = 'log'
}

export const modelRuleNameMaximumLength = 64;
export const modelRuleDescriptionMaximumLength = 500;

export type ModelRule = {
	ruleID: string;
	name: string;
	matcher: ModelRuleMatcher;
	pattern: string | null;
	description: string | null;
	action: ModelRuleAction;
	createdAt: string;
	updatedAt: string;
};
