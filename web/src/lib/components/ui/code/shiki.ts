import type { HighlighterCore } from 'shiki/core';
import { SvelteSet } from 'svelte/reactivity';
import { createLazyModule } from '$lib/lazy';

const bundledLanguages = {
	bash: () => import('@shikijs/langs/bash'),
	c: () => import('@shikijs/langs/c'),
	css: () => import('@shikijs/langs/css'),
	diff: () => import('@shikijs/langs/diff'),
	go: () => import('@shikijs/langs/go'),
	html: () => import('@shikijs/langs/html'),
	javascript: () => import('@shikijs/langs/javascript'),
	json: () => import('@shikijs/langs/json'),
	markdown: () => import('@shikijs/langs/markdown'),
	python: () => import('@shikijs/langs/python'),
	rust: () => import('@shikijs/langs/rust'),
	sql: () => import('@shikijs/langs/sql'),
	svelte: () => import('@shikijs/langs/svelte'),
	typescript: () => import('@shikijs/langs/typescript'),
	yaml: () => import('@shikijs/langs/yaml'),
};

export type SupportedLanguage = keyof typeof bundledLanguages;

const languageAliases: Record<string, SupportedLanguage> = {
	ts: 'typescript',
	js: 'javascript',
	sh: 'bash',
	shell: 'bash',
	zsh: 'bash',
	yml: 'yaml',
	md: 'markdown',
	py: 'python'
};

const loadedLanguages = new SvelteSet<string>();
const loadingLanguages = new Map<string, Promise<void>>();

function resolveSupportedLanguage(lang: string): SupportedLanguage | null {
	const normalized = lang.trim().toLowerCase();
	if (Object.hasOwn(bundledLanguages, normalized)) return normalized as SupportedLanguage;
	return Object.hasOwn(languageAliases, normalized) ? languageAliases[normalized] : null;
}

const coreHighlighter = createLazyModule<HighlighterCore>(async () => {
	const [{ createHighlighterCore }, { createJavaScriptRegexEngine }] = await Promise.all([
		import('shiki/core'),
		import('shiki/engine/javascript')
	]);
	return createHighlighterCore({
		themes: [
			import('@shikijs/themes/github-light-default'),
			import('@shikijs/themes/github-dark-default')
		],
		langs: [],
		engine: createJavaScriptRegexEngine()
	});
});

function getCoreHighlighter(): Promise<HighlighterCore> {
	return coreHighlighter.load();
}

function ensureLanguageLoaded(core: HighlighterCore, lang: SupportedLanguage): Promise<void> {
	if (core.getLoadedLanguages().includes(lang)) {
		if (!loadedLanguages.has(lang)) loadedLanguages.add(lang);
		return Promise.resolve();
	}
	let pending = loadingLanguages.get(lang);
	if (!pending) {
		pending = bundledLanguages[lang]()
			.then((grammar) => core.loadLanguage(grammar))
			.then(() => {
				loadedLanguages.add(lang);
			})
			.finally(() => {
				loadingLanguages.delete(lang);
			});
		loadingLanguages.set(lang, pending);
	}
	return pending;
}

export async function loadLanguage(lang: SupportedLanguage | (string & {})): Promise<void> {
	const canonical = resolveSupportedLanguage(lang);
	if (!canonical) return;
	const core = await getCoreHighlighter();
	await ensureLanguageLoaded(core, canonical);
}

const wrappedHighlighter = createLazyModule<HighlighterCore>(() =>
	getCoreHighlighter().then((core) =>
		new Proxy(core, {
			get(target, prop) {
				if (prop === 'codeToHtml') {
					return (code: string, options: Parameters<HighlighterCore['codeToHtml']>[1]) => {
						const requestedLang = typeof options.lang === 'string' ? options.lang : 'text';
						const canonicalLang = resolveSupportedLanguage(requestedLang);
						// Subscribe Svelte $derived callers to on-demand grammar readiness.
						loadedLanguages.has(canonicalLang ?? requestedLang);
						if (canonicalLang && !target.getLoadedLanguages().includes(canonicalLang)) {
							void ensureLanguageLoaded(target, canonicalLang).catch(() => {});
							return target.codeToHtml(code, { ...options, lang: 'text' });
						}
						if (canonicalLang) {
							return target.codeToHtml(code, { ...options, lang: canonicalLang });
						}
						if (
							requestedLang !== 'text' &&
							requestedLang !== 'plaintext' &&
							!target.getLoadedLanguages().includes(requestedLang)
						) {
							return target.codeToHtml(code, { ...options, lang: 'text' });
						}
						return target.codeToHtml(code, options);
					};
				}
				const value = Reflect.get(target, prop, target);
				return typeof value === 'function' ? value.bind(target) : value;
			}
		})
	)
);

export function getHighlighter(): Promise<HighlighterCore> {
	return wrappedHighlighter.load();
}

export const highlighter: Promise<HighlighterCore> = {
	[Symbol.toStringTag]: 'Promise',
	then(onfulfilled, onrejected) {
		return getHighlighter().then(onfulfilled, onrejected);
	},
	catch(onrejected) {
		return getHighlighter().catch(onrejected);
	},
	finally(onfinally) {
		return getHighlighter().finally(onfinally);
	}
};
