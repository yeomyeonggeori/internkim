import { carryRevocation } from '$lib/server/shared-oauth-request';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = carryRevocation;
