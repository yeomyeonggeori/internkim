<script lang="ts">
	import { createPageText } from '$lib/i18n/page-text.svelte';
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

<main class="h-full min-h-0 w-full flex-1 overflow-y-auto bg-background text-foreground">
	<div class="mx-auto grid max-w-3xl gap-6 px-4 py-6 max-sm:pt-[calc(var(--app-safe-top)+1.5rem)] max-sm:pb-[calc(var(--app-mobile-nav-height)+var(--app-ask-dock-height)+var(--app-safe-bottom)+1.5rem)] sm:px-6">
		<header class="grid gap-2">
			<h1 class="text-2xl font-semibold">{text.title}</h1>
			<p class="text-muted-foreground">{text.description}</p>
		</header>
		<BuzzAppConnection />
	</div>
</main>
