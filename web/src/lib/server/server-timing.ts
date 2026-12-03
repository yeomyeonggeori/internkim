export type ServerTimingEntry = {
	name: string;
	durationMs: number;
	description?: string;
};

export type ServerTiming = {
	measure: <T>(name: string, work: () => Promise<T> | T, description?: string) => Promise<T>;
	record: (name: string, durationMs: number, description?: string) => void;
	entries: () => readonly ServerTimingEntry[];
	headerValue: () => string;
	attach: (response: Response) => Response;
};

const validToken = /^[A-Za-z0-9!#$%&'*+\-.^_`|~]+$/;

function sanitizeToken(name: string): string {
	const trimmed = name.trim();
	if (validToken.test(trimmed)) return trimmed;
	const cleaned = trimmed.replace(/[^A-Za-z0-9!#$%&'*+\-.^_`|~]+/g, '_');
	return cleaned || 'metric';
}

function sanitizeDescription(description: string): string {
	return description.replace(/["\\\r\n]+/g, ' ').trim();
}

function formatDuration(durationMs: number): string {
	const clamped = Number.isFinite(durationMs) && durationMs > 0 ? durationMs : 0;
	return (Math.round(clamped * 10) / 10).toFixed(1);
}

export function formatServerTiming(entries: readonly ServerTimingEntry[]): string {
	return entries
		.map(({ name, durationMs, description }) => {
			const token = sanitizeToken(name);
			const dur = `dur=${formatDuration(durationMs)}`;
			const desc = description ? sanitizeDescription(description) : '';
			return desc ? `${token};${dur};desc="${desc}"` : `${token};${dur}`;
		})
		.join(', ');
}

export function createServerTiming(now: () => number = () => performance.now()): ServerTiming {
	const startedAt = now();
	const recorded: ServerTimingEntry[] = [];

	function record(name: string, durationMs: number, description?: string): void {
		recorded.push({ name, durationMs, ...(description ? { description } : {}) });
	}

	async function measure<T>(name: string, work: () => Promise<T> | T, description?: string): Promise<T> {
		const begin = now();
		try {
			return await work();
		} finally {
			record(name, now() - begin, description);
		}
	}

	function allEntries(): ServerTimingEntry[] {
		return [...recorded, { name: 'total', durationMs: now() - startedAt }];
	}

	function headerValue(): string {
		return formatServerTiming(allEntries());
	}

	function attach(response: Response): Response {
		const value = headerValue();
		if (!value) return response;
		const existing = response.headers.get('Server-Timing');
		const merged = existing ? `${existing}, ${value}` : value;
		try {
			response.headers.set('Server-Timing', merged);
			return response;
		} catch {
			// Immutable response headers (e.g. direct fetch proxy response): clone headers cleanly.
			const headers = new Headers(response.headers);
			headers.set('Server-Timing', merged);
			return new Response(response.body, {
				status: response.status,
				statusText: response.statusText,
				headers
			});
		}
	}

	return {
		measure,
		record,
		entries: () => [...recorded],
		headerValue,
		attach
	};
}
