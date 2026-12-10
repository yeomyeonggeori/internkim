import { afterEach, describe, expect, test } from 'bun:test';

import type { CompanyEvent } from '../../../src/lib/company-event';
import { followMailChanges } from '../../../src/lib/mail/follow-mail-changes';

const companyEventListeners = new Set<(event: CompanyEvent) => void>();

function hearCompanyEvents(listener: (event: CompanyEvent) => void) {
	companyEventListeners.add(listener);
	return () => {
		companyEventListeners.delete(listener);
	};
}

function announce(event: CompanyEvent) {
	for (const listener of companyEventListeners) listener(event);
}

describe('following changes to the mail', () => {
	afterEach(() => companyEventListeners.clear());

	test('refreshes when the host says the mail changed', () => {
		let changes = 0;
		const stop = followMailChanges({ onChange: () => (changes += 1), onReturn: () => {} }, hearCompanyEvents);

		announce({ kind: 'mail.changed' });
		stop();

		expect(changes).toBe(1);
	});

	test('ignores what the host says about anything else', () => {
		let changes = 0;
		const stop = followMailChanges({ onChange: () => (changes += 1), onReturn: () => {} }, hearCompanyEvents);

		announce({ kind: 'message.arrived', conversationID: 'dm-park', messageID: 'arrived' });
		stop();

		expect(changes).toBe(0);
	});

	test('stops hearing the host once it stops following', () => {
		let changes = 0;
		const stop = followMailChanges({ onChange: () => (changes += 1), onReturn: () => {} }, hearCompanyEvents);
		stop();

		announce({ kind: 'mail.changed' });

		expect(changes).toBe(0);
	});
});
