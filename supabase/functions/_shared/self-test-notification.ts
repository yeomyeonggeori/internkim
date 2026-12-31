import type { Notification } from './push-to-member-devices.ts';
import type { Locale } from './member-locale.ts';

const wording: Record<Locale, { title: string; body: string }> = {
	ko: { title: '알림 테스트', body: '이 기기로 알림이 도착합니다.' },
	en: { title: 'Notification test', body: 'Notifications arrive on this device.' }
};

export function selfTestNotification(locale: Locale): Notification {
	return { ...wording[locale], openPath: '/settings', tag: 'notification-self-test' };
}
