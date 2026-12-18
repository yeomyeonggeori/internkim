import { invokeTool } from '$lib/public-api-call';
import type { BlockedMember } from './report-and-block-contract';

export type { BlockedMember } from './report-and-block-contract';

type BlockPage = { blockedMembers: BlockedMember[]; nextCursor?: string };

export async function blockMember(memberID: string): Promise<void> {
	await invokeTool('conversation_block_add', { memberID });
}

export async function unblockMember(memberID: string): Promise<void> {
	await invokeTool('conversation_block_delete', { memberID });
}

export async function listBlockedMembers(): Promise<BlockedMember[]> {
	const blocked: BlockedMember[] = [];
	let cursor: string | undefined;
	do {
		const page: BlockPage = await invokeTool<BlockPage>('conversation_block_list', cursor === undefined ? {} : { cursor });
		blocked.push(...page.blockedMembers);
		cursor = page.nextCursor;
	} while (cursor !== undefined);
	return blocked;
}
