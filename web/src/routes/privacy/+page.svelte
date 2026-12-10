<script lang="ts">
	import LegalDocument from '$lib/legal/legal-document.svelte';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import { privacyPolicy } from '$lib/privacy-policy';
</script>

<LegalDocument document={privacyPolicy[currentLocale.value]} />
