<script lang="ts">
	import LegalDocument from '$lib/legal/legal-document.svelte';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import { termsOfService } from '$lib/terms-of-service';
</script>

<LegalDocument document={termsOfService[currentLocale.value]} />
