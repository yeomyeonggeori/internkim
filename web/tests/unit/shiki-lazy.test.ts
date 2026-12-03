import { describe, expect, test } from 'bun:test';
import { highlighter, loadLanguage } from '$lib/components/ui/code/shiki';

describe('lazy shiki highlighter', () => {
	test('loads zero language grammars upfront and loads only the requested language on demand', async () => {
		const hl = await highlighter;
		expect(hl.getLoadedLanguages()).toEqual([]);

		// Calling codeToHtml before the language loads returns plaintext HTML without throwing
		// and triggers on-demand loading for just that language.
		const initialHtml = hl.codeToHtml('echo hello', {
			lang: 'bash',
			themes: { light: 'github-light-default', dark: 'github-dark-default' }
		});
		expect(initialHtml).toContain('echo hello');

		await loadLanguage('bash');
		expect(hl.getLoadedLanguages()).toContain('bash');
		expect(hl.getLoadedLanguages()).not.toContain('typescript');
		expect(hl.getLoadedLanguages()).not.toContain('rust');

		const highlightedHtml = hl.codeToHtml('echo hello', {
			lang: 'bash',
			themes: { light: 'github-light-default', dark: 'github-dark-default' }
		});
		expect(highlightedHtml).toContain('echo');
		expect(highlightedHtml).toContain('<span');
	});

	test('normalizes common language aliases to bundled grammars', async () => {
		const hl = await highlighter;

		// Aliases of already-loaded bash highlight immediately without throwing.
		for (const alias of ['sh', 'shell', 'zsh']) {
			const html = hl.codeToHtml('echo ok', {
				lang: alias,
				themes: { light: 'github-light-default', dark: 'github-dark-default' }
			});
			expect(html).toContain('echo');
			expect(html).toContain('<span');
		}

		// Loading an alias resolves to the canonical bundled language.
		await loadLanguage('ts');
		expect(hl.getLoadedLanguages()).toContain('typescript');
		const tsHtml = hl.codeToHtml('const x: number = 1;', {
			lang: 'ts',
			themes: { light: 'github-light-default', dark: 'github-dark-default' }
		});
		expect(tsHtml).toContain('const');
		expect(tsHtml).toContain('<span');

		await loadLanguage('yml');
		expect(hl.getLoadedLanguages()).toContain('yaml');
		await loadLanguage('py');
		expect(hl.getLoadedLanguages()).toContain('python');
		await loadLanguage('js');
		expect(hl.getLoadedLanguages()).toContain('javascript');
		await loadLanguage('md');
		expect(hl.getLoadedLanguages()).toContain('markdown');
	});
});
