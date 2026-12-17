import { z } from 'zod';

const streamedChunkSchema = z.object({
	choices: z.array(z.object({ delta: z.object({ content: z.string().nullish() }).optional() })).optional()
});

export type StreamedContentReader = { read: (text: string) => string; end: () => string };

export function streamedContentReader(): StreamedContentReader {
	let unfinishedLine = '';

	function contentOfLine(line: string): string {
		if (!line.startsWith('data:')) return '';
		const data = line.slice('data:'.length).trim();
		if (data === '' || data === '[DONE]') return '';
		const chunk = streamedChunkSchema.safeParse(parsedOrNull(data));
		return chunk.success ? (chunk.data.choices ?? []).map((choice) => choice.delta?.content ?? '').join('') : '';
	}

	return {
		read(text) {
			const lines = (unfinishedLine + text).split('\n');
			unfinishedLine = lines.pop() ?? '';
			return lines.map((line) => contentOfLine(line.trimEnd())).join('');
		},
		end() {
			const content = contentOfLine(unfinishedLine.trimEnd());
			unfinishedLine = '';
			return content;
		}
	};
}

function parsedOrNull(data: string): unknown {
	try {
		return JSON.parse(data);
	} catch (thrown) {
		if (thrown instanceof SyntaxError) return null;
		throw thrown;
	}
}
