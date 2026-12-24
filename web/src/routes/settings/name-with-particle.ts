const firstSyllable = 0xac00;
const lastSyllable = 0xd7a3;
const finalConsonantCount = 28;

function particleAfter(name: string, afterConsonant: string, afterVowel: string): string {
	const lastCode = name.charCodeAt(name.length - 1);
	const endsInSyllable = lastCode >= firstSyllable && lastCode <= lastSyllable;
	if (!endsInSyllable) return `${afterConsonant}(${afterVowel})`;
	return (lastCode - firstSyllable) % finalConsonantCount === 0 ? afterVowel : afterConsonant;
}

export function withName(template: string, name: string): string {
	return template
		.replace(/\{(.)\|(.)\}/, (_pair, afterConsonant: string, afterVowel: string) => particleAfter(name, afterConsonant, afterVowel))
		.replace('{name}', () => name);
}
