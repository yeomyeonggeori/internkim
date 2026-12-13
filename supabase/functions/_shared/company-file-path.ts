const objectIDPattern = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

export function isCompanyFilePath(companyID: string, path: unknown): path is string {
	if (typeof path !== 'string' || !companyID) return false;
	const folder = `${companyID}/file/`;
	return path.startsWith(folder) && objectIDPattern.test(path.slice(folder.length));
}
