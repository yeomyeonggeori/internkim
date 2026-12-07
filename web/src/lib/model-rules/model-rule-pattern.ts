const lookaroundOpeners = ['(?=', '(?!', '(?<=', '(?<!'];

export const modelRulePatternMaximumLength = 512;

export type ModelRulePatternFault =
	| 'empty'
	| 'too_long'
	| 'does_not_compile'
	| 'lookaround'
	| 'backreference';

export function modelRulePatternFault(pattern: string): ModelRulePatternFault | undefined {
	if (pattern.length === 0) return 'empty';
	if (pattern.length > modelRulePatternMaximumLength) return 'too_long';
	if (!compilesAsUnicode(pattern)) return 'does_not_compile';
	return unsupportedConstructOf(pattern);
}

export function modelRulePatternRefusal(fault: ModelRulePatternFault): string {
	const refusals: Record<ModelRulePatternFault, string> = {
		empty: 'a regex rule needs a pattern',
		too_long: `a pattern is at most ${modelRulePatternMaximumLength} characters`,
		does_not_compile: 'the pattern is not a valid regular expression',
		lookaround: 'the pattern uses lookahead or lookbehind, which the host cannot match',
		backreference: 'the pattern refers back to a group, which the host cannot match'
	};
	return refusals[fault];
}

function compilesAsUnicode(pattern: string): boolean {
	try {
		new RegExp(pattern, 'u');
		return true;
	} catch {
		return false;
	}
}

function unsupportedConstructOf(pattern: string): ModelRulePatternFault | undefined {
	let isInClass = false;
	for (let index = 0; index < pattern.length; index++) {
		const character = pattern[index];
		if (character === '\\') {
			if (!isInClass && isBackreference(pattern.slice(index + 1))) return 'backreference';
			index++;
			continue;
		}
		if (isInClass) {
			isInClass = character !== ']';
			continue;
		}
		if (character === '[') isInClass = true;
		if (character === '(' && opensLookaround(pattern.slice(index))) return 'lookaround';
	}
	return undefined;
}

function isBackreference(escaped: string): boolean {
	return /^[1-9]/.test(escaped) || escaped.startsWith('k<');
}

function opensLookaround(rest: string): boolean {
	return lookaroundOpeners.some((opener) => rest.startsWith(opener));
}
