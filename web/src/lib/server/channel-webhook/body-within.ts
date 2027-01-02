export async function bodyWithin(request: Request, mostBytes: number): Promise<string | undefined> {
	if (Number(request.headers.get('content-length') ?? 0) > mostBytes) return undefined;
	const reader = request.body?.getReader();
	if (!reader) return '';
	const decoder = new TextDecoder();
	let body = '';
	let byteLength = 0;
	for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
		byteLength += chunk.value.byteLength;
		if (byteLength > mostBytes) {
			await reader.cancel();
			return undefined;
		}
		body += decoder.decode(chunk.value, { stream: true });
	}
	return body + decoder.decode();
}
