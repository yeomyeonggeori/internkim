import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'bun:test';
import { reportReasons } from '../../../src/lib/messenger/report-and-block-contract';
import { reasonLabels } from '../../../../supabase/functions/_shared/agent-report-mail.ts';
import { channelText } from '../../../src/lib/i18n/channel-text';

const migrationPath = join(
	import.meta.dir,
	'../../../../supabase/migrations/20261228000003_a_member_reports_a_message_and_blocks_a_colleague.sql'
);

function reasonsTheRecordAccepts(): string[] {
	const declaration = readFileSync(migrationPath, 'utf8').match(/reason text not null check \(reason in \(([^)]+)\)\)/);
	if (!declaration) throw new Error('the migration no longer lists the report reasons in a check on message_report.reason');
	return declaration[1].split(',').map((value) => value.trim().replace(/^'|'$/g, ''));
}

describe('a report reason is one list', () => {
	test('the record accepts the reasons the contract names', () => {
		expect(reasonsTheRecordAccepts()).toEqual([...reportReasons]);
	});

	test('the operator mail labels the reasons the contract names', () => {
		expect(Object.keys(reasonLabels)).toEqual([...reportReasons]);
	});

	test('the operator mail labels each reason as the Korean screen does', () => {
		expect(reasonLabels).toEqual(channelText.ko.reportReasons);
	});
});
