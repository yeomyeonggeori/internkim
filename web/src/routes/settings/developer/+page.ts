import { redirect } from '@sveltejs/kit';
import { settingsPath } from '../settings-sections';

export function load({ url }: { url: URL }) {
	redirect(308, settingsPath(url.pathname, 'security'));
}
