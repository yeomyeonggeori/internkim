const carriedRoutes = new Set(['POST /api/v1/chat/completions', 'POST /api/alpha/decisions', 'GET /api/v1/models']);

export function webPathOfModelCall(method: string, pathname: string): string | null {
	const apiStart = pathname.indexOf('/api/');
	if (apiStart < 0) return null;
	const webPath = pathname.slice(apiStart).replace(/\/+$/, '');
	return carriedRoutes.has(`${method} ${webPath}`) ? webPath : null;
}

export function asksWhoPays(method: string, pathname: string): boolean {
	return method === 'POST' && pathname.replace(/\/+$/, '').endsWith('/model-gateway/payer');
}
