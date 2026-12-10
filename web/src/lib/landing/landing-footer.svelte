<script lang="ts">
	import { privacyPolicyPath, termsOfServicePath } from '$lib/company-path';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { privacyLabel } from '$lib/i18n/privacy-label';
	import { termsLabel } from '$lib/i18n/terms-label';
	import GithubMark from './github-mark.svelte';
	import { docsURL, makerURL, repositoryURL } from './links';
	import { landingText } from './text';

	const text = createPageText(landingText);
</script>

<footer class="border-t">
	<div class="text-muted-foreground mx-auto flex w-full max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-8 text-sm sm:px-6">
		<a href={makerURL} class="hover:text-foreground mr-auto">© {new Date().getFullYear()} {text.footer.owner}. {text.footer.rights}</a>
		<a href={privacyPolicyPath} class="hover:text-foreground">{privacyLabel[currentLocale.value]}</a>
		<a href={termsOfServicePath} class="hover:text-foreground">{termsLabel[currentLocale.value]}</a>
		<a href={docsURL(currentLocale.value)} class="hover:text-foreground">{text.navigation.docs}</a>
		<a href={repositoryURL} class="hover:text-foreground flex items-center gap-1.5"><GithubMark class="size-3.5" />{text.navigation.github}</a>
		<span>{text.footer.license}</span>
	</div>
</footer>
