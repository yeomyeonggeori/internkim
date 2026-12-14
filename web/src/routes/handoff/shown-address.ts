export function shownAddressOf(url: string): string {
	if (!URL.canParse(url)) return url;
	const address = new URL(url);
	return `${address.host}${address.pathname === '/' ? '' : address.pathname}`;
}
