<script lang="ts">
	import { Badge } from '$lib/components/ui/badge';
	import { Button } from '$lib/components/ui/button';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { billingText } from './billing-text';
	import SettingsBlock from './settings-block.svelte';
	import SettingsRow from './settings-row.svelte';

	const text = createPageText(billingText);
</script>

<SettingsBlock title={text.companyKey} description={text.companyKeyDescription}>
	{#snippet tags()}<Badge>{text.companyKeyInUse}</Badge>{/snippet}
	<SettingsRow title={text.companyKeyCost} description={text.companyKeyUsage}>
		{#snippet control()}<Button variant="outline" href="/settings/host">{text.companyKeyChange}</Button>{/snippet}
	</SettingsRow>
</SettingsBlock>
