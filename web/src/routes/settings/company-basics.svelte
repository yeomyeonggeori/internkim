<script lang="ts">
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import CompanyBaseCurrency from './company-base-currency.svelte';
	import CompanyProfileImage from './company-profile-image.svelte';
	import SettingsBlock from './settings-block.svelte';
	import { companySettingsText } from './text';

	const text = createPageText(companySettingsText);
</script>

<SettingsBlock title={text.companyBasics}>
	<CompanyProfileImage />
	<CompanyBaseCurrency />
</SettingsBlock>
