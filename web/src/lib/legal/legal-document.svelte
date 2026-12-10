<script lang="ts">
	import LandingHeader from '$lib/landing/landing-header.svelte';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import { privacyContact } from '$lib/privacy-policy';

	type LegalSection = { readonly id?: string; readonly title: string; readonly paragraphs: readonly string[] };

	type LegalDocument = {
		readonly title: string;
		readonly service: string;
		readonly effective: string;
		readonly effectiveDate: string;
		readonly introduction: string;
		readonly sections: readonly LegalSection[];
		readonly contactHeading: string;
		readonly contact: string;
		readonly contactName: string;
	};

	let { document }: { document: LegalDocument } = $props();
</script>

<svelte:head>
	<title>{document.title} · {document.service}</title>
	<meta name="description" content={document.introduction} />
</svelte:head>

<div class="bg-background text-foreground min-h-dvh">
	<LandingHeader />
	<main class="mx-auto max-w-3xl px-5 py-12 sm:px-8 sm:py-16" lang={currentLocale.value}>
		<header class="space-y-4 border-b pb-8">
			<h1 class="text-3xl font-semibold tracking-tight sm:text-4xl">{document.title}</h1>
			<p class="text-muted-foreground text-sm">{document.effective} <time datetime={document.effectiveDate}>{document.effectiveDate}</time></p>
			<p class="text-muted-foreground leading-7">{document.introduction}</p>
		</header>
		{#each document.sections as section (section.title)}
			<section id={section.id} class="mt-8 scroll-mt-20 space-y-3">
				<h2 class="text-xl font-semibold">{section.title}</h2>
				{#each section.paragraphs as paragraph (paragraph)}
					<p class="leading-7">{paragraph}</p>
				{/each}
			</section>
		{/each}
		<section class="mt-8 space-y-3">
			<h2 class="text-xl font-semibold">{document.contactHeading}</h2>
			<p class="leading-7">{document.contact}</p>
			<address class="flex flex-col items-start gap-2 not-italic">
				<span>{document.contactName}</span>
				<a href={`mailto:${privacyContact.email}`} class="underline underline-offset-4">{privacyContact.email}</a>
				<a href={privacyContact.phoneHref} class="underline underline-offset-4">{currentLocale.value === 'ko' ? privacyContact.phone : privacyContact.internationalPhone}</a>
			</address>
		</section>
	</main>
</div>
