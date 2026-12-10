<script lang="ts">
	import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
	import ExternalLinkIcon from '@lucide/svelte/icons/external-link';
	import { Button } from '$lib/components/ui/button';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { kimMiniModels, kimMiniPaymentLinks } from '$lib/kimmini/payment-links';
	import { kimMiniText } from '$lib/kimmini/text';
	import LandingFooter from '$lib/landing/landing-footer.svelte';
	import LandingHeader from '$lib/landing/landing-header.svelte';
	import { docsURL } from '$lib/landing/links';

	const text = createPageText(kimMiniText);
</script>

<svelte:head>
	<title>{text.title}</title>
	<meta name="description" content={text.description} />
	<meta property="og:title" content={text.title} />
	<meta property="og:description" content={text.description} />
</svelte:head>

{#snippet sectionHeading(id: string, title: string)}
	<h2 {id} class="mx-auto max-w-3xl text-center text-3xl leading-tight font-bold tracking-tight break-keep text-balance sm:text-5xl">{title}</h2>
{/snippet}

<div class="bg-background text-foreground min-h-dvh">
	<LandingHeader />

	<main lang={currentLocale.value}>
		<section class="px-4 pt-12 text-center sm:px-6 sm:pt-20">
			<p class="text-brand text-sm font-semibold sm:text-base">{text.hero.badge}</p>
			<h1 class="mt-2 text-5xl font-bold tracking-tight sm:text-7xl">{text.hero.name}</h1>
			<p class="mx-auto mt-4 max-w-2xl text-xl leading-snug font-semibold tracking-tight break-keep text-balance sm:text-3xl">{text.hero.headline}</p>
			<p class="text-muted-foreground mx-auto mt-4 max-w-xl leading-7 break-keep sm:text-lg">{text.hero.lead}</p>
			<div class="mt-7 flex flex-wrap items-center justify-center gap-x-6 gap-y-3">
				<Button size="lg" href="#models" class="bg-brand hover:bg-brand/90 text-brand-foreground h-11 rounded-full px-6 text-base">{text.hero.preorder}</Button>
				<a href={docsURL(currentLocale.value, 'kim-mini')} class="text-brand flex items-center gap-0.5 font-medium underline-offset-4 hover:underline">
					{text.hero.docs}
					<ChevronRightIcon class="size-4" />
				</a>
			</div>
			<p class="text-muted-foreground mt-4 text-sm tabular-nums">{text.hero.fromPrice}</p>
			<img src="/landing/kim-mini.webp" alt={text.hero.pictureAlt} width="1440" height="990" class="mx-auto mt-10 aspect-[16/11] w-full max-w-5xl rounded-2xl object-cover sm:mt-14 sm:rounded-3xl" />
		</section>

		<section class="px-4 py-16 sm:px-6 sm:py-24" aria-labelledby="kimmini-setup">
			{@render sectionHeading('kimmini-setup', text.setup.title)}
			<ol class="mx-auto mt-10 grid max-w-5xl gap-x-10 gap-y-8 sm:mt-14 md:grid-cols-3">
				{#each text.setup.steps as step, index (step.title)}
					<li class="grid content-start gap-2 border-t pt-5">
						<h3 class="text-lg font-semibold break-keep"><span class="text-muted-foreground mr-2 tabular-nums">{index + 1}</span>{step.title}</h3>
						<p class="text-muted-foreground text-sm leading-6 break-keep">{step.body}</p>
					</li>
				{/each}
			</ol>
		</section>

		<section class="bg-zinc-950 px-4 py-16 text-zinc-50 sm:px-6 sm:py-24" aria-labelledby="kimmini-protection">
			{@render sectionHeading('kimmini-protection', text.protection.title)}
			<dl class="mx-auto mt-10 grid max-w-5xl gap-x-10 gap-y-10 sm:mt-14 sm:grid-cols-2 lg:grid-cols-3">
				{#each text.protection.items as item (item.title)}
					<div class="grid content-start gap-2 border-t border-zinc-800 pt-5">
						<dt class="text-lg font-semibold break-keep">{item.title}</dt>
						<dd class="text-sm leading-6 break-keep text-zinc-400">{item.body}</dd>
					</div>
				{/each}
			</dl>
		</section>

		<section id="models" class="scroll-mt-14 px-4 py-16 sm:px-6 sm:py-24" aria-labelledby="kimmini-models">
			{@render sectionHeading('kimmini-models', text.models.title)}
			<div class="mx-auto mt-10 grid max-w-4xl grid-cols-2 sm:mt-14">
				{#each kimMiniModels as model, index (model)}
					{@const choice = text.models[model]}
					<div class="flex flex-col items-center gap-3 px-2 text-center sm:px-8 {index > 0 ? 'border-l' : ''}">
						<h3 class="text-xl font-semibold tracking-tight sm:text-3xl">{choice.name}</h3>
						<p class="text-brand min-h-5 text-xs font-semibold sm:text-sm">{choice.badge}</p>
						<p class="text-muted-foreground max-w-60 text-sm leading-6 break-keep">{choice.tagline}</p>
						<p class="mt-auto pt-2 text-3xl font-bold tracking-tight tabular-nums sm:text-4xl">{choice.price}</p>
						<Button href={kimMiniPaymentLinks[model]} target="_blank" rel="noopener noreferrer" class="bg-brand hover:bg-brand/90 text-brand-foreground h-10 rounded-full px-5">
							{choice.preorder}
							<ExternalLinkIcon />
						</Button>
					</div>
				{/each}
			</div>
			<div class="mx-auto mt-12 max-w-4xl border-t pt-8">
				<h3 class="text-center text-sm font-semibold">{text.models.shared.title}</h3>
				<dl class="mt-5 grid grid-cols-2 gap-x-6 gap-y-5 text-center text-sm sm:grid-cols-4">
					{#each text.models.shared.specs as spec (spec.label)}
						<div class="grid content-start gap-1">
							<dt class="text-muted-foreground">{spec.label}</dt>
							<dd class="font-medium break-keep">{spec.value}</dd>
						</div>
					{/each}
				</dl>
				<p class="text-muted-foreground mx-auto mt-8 max-w-2xl text-center text-xs leading-5 break-keep">{text.models.note}</p>
			</div>
		</section>
	</main>

	<LandingFooter />
</div>
