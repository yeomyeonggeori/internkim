export function taskLinkOf(taskID: string, page: URL): string {
	const link = new URL(page);
	link.search = '';
	link.hash = '';
	link.searchParams.set('task', taskID);
	return link.toString();
}
