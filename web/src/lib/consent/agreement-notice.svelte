<script lang="ts">
	import { privacyPolicyPath, termsOfServicePath } from '$lib/company-path';
	import { agreementNoticeText } from '$lib/i18n/agreement-notice-text';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { privacyLabel } from '$lib/i18n/privacy-label';
	import { termsLabel } from '$lib/i18n/terms-label';

	const text = createPageText(agreementNoticeText);
</script>

<p class="text-muted-foreground text-center text-sm break-keep text-balance">
	{text.beforeTerms}<a href={termsOfServicePath} target="_blank" rel="noopener" class="underline underline-offset-4 whitespace-nowrap hover:text-foreground">{termsLabel[currentLocale.value]}</a>{text.betweenDocuments}<a href={privacyPolicyPath} target="_blank" rel="noopener" class="underline underline-offset-4 whitespace-nowrap hover:text-foreground">{privacyLabel[currentLocale.value]}</a>{text.afterPrivacy}
</p>
