import type {
	ConversationBlockAddResult,
	ConversationBlockDeleteResult,
	ConversationBlockListInput,
	ConversationBlockListResult,
	ConversationBlockMemberInput
} from '../catalog/reports-and-blocks';
import { memberCannotBeBlockedCode } from '$lib/messenger/report-and-block-contract';
import { namedMember, newestFirstCursorOf, olderThanClause } from './report-tools';
import { fetchedPageSize, pageOfFetched } from './list-page';
import type { RecordContext } from './company';
import { InputRefused, refusalOfPostgresError } from '../refusal';

type BlockRow = { blocked_member_id: string; blocked_at: string };

const uniqueViolation = '23505';

const codesOfAMemberWhoCannotBeBlocked = new Set([
	'42501',
	'23514',
	'23503',
	'22P02'
]);

export async function conversationBlockAdd(
	context: RecordContext,
	input: ConversationBlockMemberInput
): Promise<ConversationBlockAddResult> {
	const { error } = await context.caller
		.from('member_block')
		.insert({ member_id: context.requesterID, blocked_member_id: input.memberID });
	if (error && error.code !== uniqueViolation) {
		if (codesOfAMemberWhoCannotBeBlocked.has(error.code)) {
			throw new InputRefused(
				`${input.memberID} is not a colleague the requester can block: it is the requester or nobody in their company`,
				memberCannotBeBlockedCode
			);
		}
		throw refusalOfPostgresError(error);
	}
	return { blockedMemberID: input.memberID };
}

export async function conversationBlockDelete(
	context: RecordContext,
	input: ConversationBlockMemberInput
): Promise<ConversationBlockDeleteResult> {
	const { error } = await context.caller
		.from('member_block')
		.delete()
		.eq('member_id', context.requesterID)
		.eq('blocked_member_id', input.memberID);
	if (error) throw refusalOfPostgresError(error);
	return { unblockedMemberID: input.memberID };
}

export async function conversationBlockList(
	context: RecordContext,
	input: ConversationBlockListInput
): Promise<ConversationBlockListResult> {
	const after = newestFirstCursorOf('conversation_block_list', input);
	const listed = blocksOfTheRequester(context, 'blocked_member_id, blocked_at');
	const [page, total] = await Promise.all([
		(after ? listed.or(olderThanClause('blocked_at', 'blocked_member_id', after)) : listed)
			.order('blocked_at', { ascending: false })
			.order('blocked_member_id', { ascending: false })
			.limit(fetchedPageSize(input))
			.returns<BlockRow[]>(),
		blocksOfTheRequester(context, 'blocked_member_id', { count: 'exact' }).limit(1)
	]);
	if (page.error) throw refusalOfPostgresError(page.error);
	if (total.error) throw refusalOfPostgresError(total.error);
	const { items, totalCount, nextCursor } = pageOfFetched(page.data ?? [], total.count ?? 0, (row) => [row.blocked_at, row.blocked_member_id], input);
	return {
		blockedMembers: items.map((row) => ({ ...namedMember(context, row.blocked_member_id), blockedAt: row.blocked_at })),
		totalCount,
		...(nextCursor ? { nextCursor } : {})
	};
}

function blocksOfTheRequester(context: RecordContext, columns: string, options?: { count: 'exact' }) {
	return context.caller.from('member_block').select(columns, options).eq('member_id', context.requesterID);
}
