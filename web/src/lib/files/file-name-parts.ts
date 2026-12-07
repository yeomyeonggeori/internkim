export type FileNameParts = { head: string; tail: string };

const keptStemCharacterCount = 6;

export function splitForMiddleTruncation(fileName: string): FileNameParts {
	const characters = Array.from(fileName);
	const tailLength = keptStemCharacterCount + extensionLengthOf(fileName);
	if (characters.length <= tailLength) return { head: fileName, tail: '' };
	return { head: characters.slice(0, -tailLength).join(''), tail: characters.slice(-tailLength).join('') };
}

function extensionLengthOf(fileName: string): number {
	const extensionAt = fileName.lastIndexOf('.');
	return extensionAt > 0 ? Array.from(fileName.slice(extensionAt)).length : 0;
}
