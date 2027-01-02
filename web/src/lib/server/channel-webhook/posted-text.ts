import { z } from 'zod';

export type PostedText = { text: string } | { refusal: 'invalid_payload' | 'no_text' };

const payloadSchema = z.object({ text: z.string().optional() });

export function postedTextIn(body: string): PostedText {
	const payload = payloadSchema.safeParse(jsonIn(body));
	if (!payload.success) return { refusal: 'invalid_payload' };
	const text = markdownOfSlackText(payload.data.text ?? '').trim();
	return text ? { text } : { refusal: 'no_text' };
}

function jsonIn(written: string): unknown {
	try {
		return JSON.parse(written);
	} catch {
		return undefined;
	}
}

// Slack's message text grammar: https://api.slack.com/reference/surfaces/formatting
const slackReferencePattern = /<([^<>|]+)(?:\|([^<>]*))?>/g;
const linkPattern = /^(?:https?:\/\/|mailto:)/;
const escapedCharacters: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>' };

export function markdownOfSlackText(text: string): string {
	return text
		.replace(slackReferencePattern, (written, target: string, label: string | undefined) => {
			if (linkPattern.test(target)) return label ? `[${label}](${target})` : target;
			if (target.startsWith('#') && label) return `#${label}`;
			if (target.startsWith('!date^') && label) return label;
			return written;
		})
		.replace(/&(?:amp|lt|gt);/g, (escaped) => escapedCharacters[escaped] ?? escaped);
}
