import { marked, type Token } from 'marked';

const webAddressPattern = /^https?:\/\//;

export function firstLinkIn(markdown: string): string {
	const addresses: string[] = [];
	marked.walkTokens(marked.lexer(markdown), (token: Token) => {
		if (token.type === 'link' && webAddressPattern.test(token.href)) addresses.push(token.href);
	});
	return addresses[0] ?? '';
}
