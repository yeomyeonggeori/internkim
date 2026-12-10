import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import {
	messageReplyCategory,
	replyConversationIDKey,
	replyKindKey,
	replyKinds,
	replySenderIDKey
} from '../../../../supabase/functions/_shared/push-vocabulary.ts';

function sourceOf(path: string): string {
	return readFileSync(new URL(path, import.meta.url), 'utf8');
}

const iPhoneReply = sourceOf(
	'../../../../.dependency/internkim-app/src-tauri/plugins/foreground-notifications/ios/Sources/NotificationReply.swift'
);
const androidReply = sourceOf(
	'../../../../.dependency/internkim-app/sender-notification/android/src/main/java/ai/intern/kim/notification/ReplyTarget.java'
);

describe('the fields a message push names its reply target in', () => {
	test('carry the category the iPhone app registers its reply action under', () => {
		expect(iPhoneReply).toContain(`categoryIdentifier = "${messageReplyCategory}"`);
	});

	test('are the ones the iPhone app reads', () => {
		for (const key of [replyConversationIDKey, replyKindKey, replySenderIDKey]) {
			expect(iPhoneReply).toContain(`userInfo["${key}"]`);
		}
	});

	test('name only kinds the iPhone app answers', () => {
		for (const kind of replyKinds) {
			expect(iPhoneReply).toContain(`case "${kind}":`);
		}
	});

	test('name only kinds the Android app answers', () => {
		for (const kind of replyKinds) {
			expect(androidReply).toContain(`= "${kind}";`);
		}
	});

	test('are the ones the Android app reads', () => {
		expect(androidReply).toContain(`conversationKey = "${replyConversationIDKey}"`);
		expect(androidReply).toContain(`kindKey = "${replyKindKey}"`);
		expect(androidReply).toContain(`senderKey = "${replySenderIDKey}"`);
	});
});
