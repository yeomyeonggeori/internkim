import type { RequestHandler } from './$types';
import { translationAnswered } from '$lib/server/interpretation/translation';

export const POST: RequestHandler = (event) => translationAnswered(event);
