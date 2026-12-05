<script lang="ts">
	import LandingHeader from '$lib/landing/landing-header.svelte';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import { privacyContact, privacyPolicy } from '$lib/privacy-policy';

	const policy = $derived(privacyPolicy[currentLocale.value]);
</script>

<svelte:head>
	<title>{policy.title} · {policy.service}</title>
	<meta name="description" content={policy.introduction} />
</svelte:head>

<div class="bg-background text-foreground min-h-dvh">
	<LandingHeader />
	<main class="mx-auto max-w-3xl px-5 py-12 sm:px-8 sm:py-16" lang={currentLocale.value}>
		<header class="space-y-4 border-b pb-8">
			<h1 class="text-3xl font-semibold tracking-tight sm:text-4xl">{policy.title}</h1>
			<p class="text-muted-foreground text-sm">{policy.effective} <time datetime="2026-12-05">2026-12-05</time></p>
			<p class="text-muted-foreground leading-7">{policy.introduction}</p>
		</header>
		{#each policy.sections as section (section.title)}
			<section class="mt-8 space-y-3">
				<h2 class="text-xl font-semibold">{section.title}</h2>
				{#each section.paragraphs as paragraph (paragraph)}
					<p class="leading-7">{paragraph}</p>
				{/each}
			</section>
		{/each}
		<section class="mt-8 space-y-3">
			<h2 class="text-xl font-semibold">{policy.contactHeading}</h2>
			<p class="leading-7">{policy.contact}</p>
			<address class="flex flex-col items-start gap-2 not-italic">
				<span>{policy.contactName}</span>
				<a href={`mailto:${privacyContact.email}`} class="underline underline-offset-4">{privacyContact.email}</a>
				<a href={privacyContact.phoneHref} class="underline underline-offset-4">{currentLocale.value === 'ko' ? privacyContact.phone : privacyContact.internationalPhone}</a>
			</address>
		</section>
	</main>
</div>
