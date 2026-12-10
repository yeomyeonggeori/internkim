import { redirect } from '@sveltejs/kit';
import { kimMiniPath } from '$lib/company-path';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ url }) => redirect(308, `${kimMiniPath}${url.search}`);
