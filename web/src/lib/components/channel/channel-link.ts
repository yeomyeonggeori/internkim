import { marked, type Token } from 'marked';

const webAddressPattern = /^https?:\/\//;

export function firstLinkIn(markdown: string): string {
	const addresses: string[] = [];
	marked.walkTokens(marked.lexer(markdown), (token: Token) => {
		if (token.type === 'link' && webAddressPattern.test(token.href)) addresses.push(token.href);
	});
	return addresses[0] ?? '';
}

export function textWithoutClosingLink(markdown: string, link: string): string {
	const lines = markdown.trimEnd().split('\n');
	const isLinkAlone = lines.at(-1)?.trim() === link;
	return isLinkAlone ? lines.slice(0, -1).join('\n').trimEnd() : markdown;
}
