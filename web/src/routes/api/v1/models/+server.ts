import type { RequestHandler } from './$types';
import { modelListAnswered } from '$lib/server/model-gateway/model-call';

export const GET: RequestHandler = (event) => modelListAnswered(event);
