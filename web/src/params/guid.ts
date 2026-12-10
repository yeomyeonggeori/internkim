import type { ParamMatcher } from '@sveltejs/kit';
import { z } from 'zod';

export const match: ParamMatcher = (parameter) => z.guid().safeParse(parameter).success;
