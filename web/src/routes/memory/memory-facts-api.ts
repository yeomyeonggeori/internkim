import { z } from 'zod';
import { adminApiFetch } from '$lib/admin-api';
import { callCompanyApp } from '$lib/host-bridge';
import { invokeTool } from '$lib/public-api-call';
import { isSupabaseConfigured } from '$lib/supabase';
import { circleListResultSchema, type ListedCircle } from '$lib/data-room/schemas';
import { memoryFactSchema, memoryIndexSchema, memoryLayerSchema, memoryScopeTypes } from '$lib/memory/memory-fact';
import type { MemoryChange } from './memory-change';
import { MemoryReadError } from './memory-read-error';

export const memoryFactsResponseSchema = z.object({
	personID: z.string(),
	layers: z.array(memoryLayerSchema),
	index: memoryIndexSchema,
	facts: z.array(memoryFactSchema)
});

export const memoryRecalledSchema = z.object({
	factID: z.string().min(1),
	scopeType: z.enum(memoryScopeTypes),
	scopeID: z.string().optional(),
	content: z.string().min(1)
});

export const memoryRecallResponseSchema = z.object({
	facts: z.array(memoryRecalledSchema),
	degradedReason: z.string().optional()
});

export type { MemoryFact, MemoryLayer } from '$lib/memory/memory-fact';
export type MemoryFactsResponse = z.infer<typeof memoryFactsResponseSchema>;
export type MemoryRecallResponse = z.infer<typeof memoryRecallResponseSchema>;

const defaultLimit = 200;

export async function fetchMemoryFacts(): Promise<MemoryFactsResponse> {
	const document = isSupabaseConfigured() ? await askTheCompanyApp() : await askTheDevice();
	return memoryFactsResponseSchema.parse(document);
}

export async function fetchCircles(): Promise<ListedCircle[]> {
	if (!isSupabaseConfigured()) return [];
	return circleListResultSchema.parse(await invokeTool('circle_list', {})).circles;
}

export function factForgetRequest(factIDs: string[], reason: string): MemoryChange {
	const trimmedReason = reason.trim();
	return {
		capability: 'person.memory.facts.forget',
		path: '/memory/api/facts/forget',
		body: { factIDs, ...(trimmedReason ? { reason: trimmedReason } : {}) }
	};
}

export async function forgetMemoryFact(factID: string, reason: string): Promise<void> {
	await changeMemory(factForgetRequest([factID], reason));
}

async function askTheDevice(): Promise<unknown> {
	const response = await adminApiFetch(`/memory/api/facts?limit=${defaultLimit}`);
	if (!response.ok) {
		throw new MemoryReadError(`Memory facts request returned ${response.status}`, response.status);
	}
	return response.json();
}

async function askTheCompanyApp(): Promise<unknown> {
	const answer = await callCompanyApp({ capability: 'person.memory.facts', body: { limit: defaultLimit } });
	if (answer.status >= 400) throw new MemoryReadError(`Memory facts request returned ${answer.status}`, answer.status);
	return answer.body;
}

async function changeMemory(change: MemoryChange): Promise<void> {
	if (isSupabaseConfigured()) {
		const answer = await callCompanyApp({ capability: change.capability, body: change.body });
		if (answer.status >= 400) throw new Error(`Memory forget request returned ${answer.status}`);
		return;
	}
	const response = await adminApiFetch(change.path, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(change.body)
	});
	if (!response.ok) {
		throw new Error(`Memory forget request returned ${response.status}`);
	}
}
