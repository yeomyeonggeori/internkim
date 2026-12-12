import type { RequestHandler } from './$types';
import { modelCallAnswered, modelRoutes } from '$lib/server/model-gateway/model-call';

export const POST: RequestHandler = (event) => modelCallAnswered(event, modelRoutes.chatCompletions);
