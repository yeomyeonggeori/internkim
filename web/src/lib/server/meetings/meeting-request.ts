import { error } from '@sveltejs/kit';
import type { z } from 'zod';

export async function bodyAs<Schema extends z.ZodType>(request: Request, schema: Schema): Promise<z.infer<Schema>> {
	const body: unknown = await request.json().catch(() => undefined);
	const parsed = schema.safeParse(body);
	if (!parsed.success) error(400, `the body is not what this endpoint takes: ${parsed.error.issues.map((issue) => issue.message).join('; ')}`);
	return parsed.data;
}

export function sfuAnswerResponse(answer: { status: number; body: unknown }): Response {
	return new Response(JSON.stringify(answer.body), { status: answer.status, headers: { 'Content-Type': 'application/json' } });
}
