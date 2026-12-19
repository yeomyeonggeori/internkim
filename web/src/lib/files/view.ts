import type { SupportedLanguage } from '$lib/components/ui/code/shiki';
export function formatFileSize(bytes: number): string {
	if (bytes < 1024) return `${bytes} B`;
	const units = ['KB', 'MB', 'GB', 'TB'];
	let size = bytes / 1024;
	let unitIndex = 0;
	while (size >= 1024 && unitIndex < units.length - 1) {
		size /= 1024;
		unitIndex += 1;
	}
	const rounded = size >= 10 ? Math.round(size) : Math.round(size * 10) / 10;
	return `${rounded} ${units[unitIndex]}`;
}

export function formatModified(isoTimestamp: string, locale: 'ko' | 'en'): string {
	const modified = new Date(isoTimestamp);
	if (Number.isNaN(modified.getTime())) return '';
	const dayInMilliseconds = 24 * 60 * 60 * 1000;
	const startOfToday = new Date();
	startOfToday.setHours(0, 0, 0, 0);
	const dayDifference = Math.floor((startOfToday.getTime() - modified.getTime()) / dayInMilliseconds) + 1;

	if (dayDifference <= 0) return locale === 'ko' ? '오늘' : 'Today';
	if (dayDifference === 1) return locale === 'ko' ? '어제' : 'Yesterday';
	if (dayDifference < 7) return locale === 'ko' ? `${dayDifference}일 전` : `${dayDifference} days ago`;
	return modified.toLocaleDateString(locale === 'ko' ? 'ko-KR' : 'en-US', {
		year: 'numeric',
		month: 'short',
		day: 'numeric'
	});
}


const languageByExtension: Record<string, SupportedLanguage> = {
	xml: 'html',
	css: 'css',
	js: 'javascript',
	mjs: 'javascript',
	cjs: 'javascript',
	jsx: 'javascript',
	ts: 'typescript',
	mts: 'typescript',
	cts: 'typescript',
	tsx: 'typescript',
	json: 'json',
	jsonc: 'json',
	py: 'python',
	go: 'go',
	rs: 'rust',
	sql: 'sql',
	svelte: 'svelte',
	yaml: 'yaml',
	yml: 'yaml',
	sh: 'bash',
	bash: 'bash',
	zsh: 'bash',
	c: 'c',
	h: 'c',
	diff: 'diff',
	patch: 'diff',
	env: 'bash',
	ini: 'bash',
	conf: 'bash',
	toml: 'bash'
};

export function codeLanguageForFile(fileName: string): SupportedLanguage | null {
	const extension = fileName.split('.').pop()?.toLowerCase() ?? '';
	return languageByExtension[extension] ?? null;
}
