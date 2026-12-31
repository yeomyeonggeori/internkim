import { invokeTool } from '$lib/public-api-call';

export async function sendTestNotification(): Promise<{ reachedCount: number }> {
	return invokeTool<{ reachedCount: number }>('notification_test_send', {});
}
