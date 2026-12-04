import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { failureCauses } from '../../../src/lib/messenger/failure-cause';

const failureCauseSource = readFileSync(
	new URL('../../../../.dependency/blueclaw/.dependency/blueprotocol/agentcontract/failure_cause.go', import.meta.url),
	'utf8'
);

function runtimeFailureCauses(): string[] {
	return [...failureCauseSource.matchAll(/FailureCause\w+\s+FailureCause\s*=\s*"([^"]+)"/g)].map((match) => match[1]);
}

const membershipRefusals = ['no_company', 'not_a_member'];

function recordCreditRefusals(): string[] {
	const migrations = new URL('../../../../supabase/migrations/', import.meta.url);
	const definitions = readdirSync(migrations)
		.sort()
		.map((name) => readFileSync(new URL(name, migrations), 'utf8'))
		.filter((source) => /function public\.company_member_credit_refusal\(/.test(source));
	const latest = definitions.at(-1) ?? '';
	const body = latest.slice(latest.lastIndexOf('function public.company_member_credit_refusal('));
	const refusals = [...body.matchAll(/return '([a-z_]+)'/g)].map((match) => match[1]);
	return refusals.filter((refusal) => !membershipRefusals.includes(refusal));
}

describe('the failure causes are one list', () => {
	test('every credit refusal the model gateway answers is a cause the runtime names', () => {
		expect(recordCreditRefusals().length).toBeGreaterThan(0);
		for (const refusal of recordCreditRefusals()) expect(runtimeFailureCauses()).toContain(refusal);
	});

	test('the messenger frames every cause the runtime can name', () => {
		expect(runtimeFailureCauses().length).toBeGreaterThan(0);
		const screenFailureCauses: string[] = [...failureCauses];
		expect(screenFailureCauses.sort()).toEqual(runtimeFailureCauses().sort());
	});
});
