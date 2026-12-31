import { describe, expect, test } from 'bun:test';
import { selfTestNotification } from '../../../../supabase/functions/_shared/self-test-notification.ts';

describe('a member testing their own notifications', () => {
	test('reads the same words every time, in their own language', () => {
		expect(selfTestNotification('ko')).toEqual({
			title: '알림 테스트',
			body: '이 기기로 알림이 도착합니다.',
			openPath: '/settings',
			tag: 'notification-self-test'
		});
		expect(selfTestNotification('en')).toEqual({
			title: 'Notification test',
			body: 'Notifications arrive on this device.',
			openPath: '/settings',
			tag: 'notification-self-test'
		});
	});
});
