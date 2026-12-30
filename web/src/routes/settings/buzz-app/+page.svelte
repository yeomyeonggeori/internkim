<script lang="ts">
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import SettingsPage from '../settings-page.svelte';
	import BuzzAppConnection from './buzz-app-connection.svelte';

	const text = createPageText({
		ko: {
			title: 'Buzz 앱 연결',
			description: '모바일·데스크톱 Buzz 앱에서 아래 정보로 로그인하세요.'
		},
		en: {
			title: 'Connect Buzz app',
			description: 'Sign in to a mobile or desktop Buzz app with the details below.'
		}
	});
</script>

<svelte:head><title>{text.title}</title></svelte:head>

<SettingsPage title={text.title} description={text.description}>
	<BuzzAppConnection />
</SettingsPage>
