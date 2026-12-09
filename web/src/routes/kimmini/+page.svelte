<script lang="ts">
	import ArrowDownIcon from '@lucide/svelte/icons/arrow-down';
	import CheckIcon from '@lucide/svelte/icons/check';
	import ExternalLinkIcon from '@lucide/svelte/icons/external-link';
	import { Badge } from '$lib/components/ui/badge';
	import { Button } from '$lib/components/ui/button';
	import * as Card from '$lib/components/ui/card';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { kimMiniModels, kimMiniPaymentLinks } from '$lib/kimmini/payment-links';
	import { kimMiniText } from '$lib/kimmini/text';
	import LandingFooter from '$lib/landing/landing-footer.svelte';
	import LandingHeader from '$lib/landing/landing-header.svelte';
	import { docsURL } from '$lib/landing/links';

	const text = createPageText(kimMiniText);
	const kimMiniPicture = '/landing/kim-mini.webp';
</script>

<svelte:head>
	<title>{text.title}</title>
	<meta name="description" content={text.description} />
	<meta property="og:title" content={text.title} />
	<meta property="og:description" content={text.description} />
</svelte:head>

{#snippet sectionHeading(id: string, title: string)}
	<h2 {id} class="text-3xl leading-tight font-bold tracking-tight break-keep text-balance sm:text-4xl">{title}</h2>
{/snippet}

<div class="bg-background text-foreground min-h-dvh">
	<LandingHeader />

	<main lang={currentLocale.value}>
		<section class="mx-auto grid w-full max-w-6xl items-center gap-12 px-4 pt-14 pb-20 sm:px-6 sm:pt-20 lg:grid-cols-[minmax(0,1fr)_minmax(0,31rem)] lg:pt-24 lg:pb-28">
			<div class="grid content-start gap-7">
				<Badge variant="secondary">{text.hero.badge}</Badge>
				<h1 class="text-[2.5rem] leading-[1.15] font-bold tracking-tight break-keep text-balance sm:text-[3.4rem]">{text.hero.headline}</h1>
				<p class="text-muted-foreground max-w-xl text-lg leading-8 break-keep">{text.hero.lead}</p>
				<div class="flex flex-wrap items-center gap-3">
					<Button size="lg" href="#models" class="bg-brand hover:bg-brand/90 text-brand-foreground">
						{text.hero.preorder}
						<ArrowDownIcon />
					</Button>
					<Button size="lg" variant="outline" href={docsURL(currentLocale.value, 'kim-mini')}>{text.hero.docs}</Button>
				</div>
				<ul class="text-muted-foreground flex flex-wrap gap-x-5 gap-y-2 text-sm">
					{#each text.hero.facts as fact (fact)}
						<li class="flex items-center gap-1.5"><CheckIcon class="size-3.5" />{fact}</li>
					{/each}
				</ul>
			</div>
			<Card.Root class="gap-0 overflow-hidden py-0">
				<img src={kimMiniPicture} alt={text.hero.pictureAlt} width="1440" height="990" class="aspect-[16/11] w-full object-cover" />
			</Card.Root>
		</section>

		<section class="bg-muted/40 border-y" aria-labelledby="kimmini-setup">
			<div class="mx-auto grid w-full max-w-6xl gap-10 px-4 py-20 sm:px-6 sm:py-24">
				{@render sectionHeading('kimmini-setup', text.setup.title)}
				<ol class="grid gap-4 md:grid-cols-3">
					{#each text.setup.steps as step, index (step.title)}
						<li>
							<Card.Root class="h-full">
								<Card.Header>
									<Badge variant="outline">{index + 1}</Badge>
									<Card.Title class="text-lg">{step.title}</Card.Title>
									<Card.Description class="leading-7 break-keep">{step.body}</Card.Description>
								</Card.Header>
							</Card.Root>
						</li>
					{/each}
				</ol>
			</div>
		</section>

		<section class="mx-auto grid w-full max-w-6xl gap-10 px-4 py-20 sm:px-6 sm:py-24" aria-labelledby="kimmini-protection">
			{@render sectionHeading('kimmini-protection', text.protection.title)}
			<div class="grid gap-4 md:grid-cols-3">
				{#each text.protection.items as item (item.title)}
					<Card.Root>
						<Card.Header>
							<Card.Title>{item.title}</Card.Title>
							<Card.Description class="leading-7 break-keep">{item.body}</Card.Description>
						</Card.Header>
					</Card.Root>
				{/each}
			</div>
		</section>

		<section id="models" class="bg-muted/40 scroll-mt-14 border-t" aria-labelledby="kimmini-models">
			<div class="mx-auto grid w-full max-w-6xl gap-10 px-4 py-20 sm:px-6 sm:py-24">
				{@render sectionHeading('kimmini-models', text.models.title)}
				<div class="grid gap-4 md:grid-cols-2">
					{#each kimMiniModels as model (model)}
						{@const choice = text.models[model]}
						<Card.Root>
							<img src={kimMiniPicture} alt="" width="1440" height="990" loading="lazy" class="aspect-[16/7] w-full border-b object-cover" />
							<Card.Header>
								<div class="flex items-center gap-2">
									<Card.Title class="text-lg">{choice.name}</Card.Title>
									{#if choice.badge}<Badge variant="secondary">{choice.badge}</Badge>{/if}
								</div>
								<Card.Description class="leading-6 break-keep">{choice.tagline}</Card.Description>
							</Card.Header>
							<Card.Content class="grid gap-5">
								<div class="flex items-baseline gap-2">
									<p class="text-4xl font-bold tracking-tight">{choice.price}</p>
									<span class="text-muted-foreground text-sm">{text.models.priceTerms}</span>
								</div>
								<dl class="divide-y text-sm">
									{#each choice.specs as spec (spec.label)}
										<div class="grid grid-cols-[6rem_minmax(0,1fr)] gap-4 py-2.5 first:pt-0 last:pb-0">
											<dt class="text-muted-foreground">{spec.label}</dt>
											<dd class="font-medium break-keep">{spec.value}</dd>
										</div>
									{/each}
								</dl>
							</Card.Content>
							<Card.Footer class="mt-auto">
								<Button size="lg" href={kimMiniPaymentLinks[model]} target="_blank" rel="noopener noreferrer" class="bg-brand hover:bg-brand/90 text-brand-foreground w-full">
									{choice.preorder}
									<ExternalLinkIcon />
								</Button>
							</Card.Footer>
						</Card.Root>
					{/each}
				</div>
				<Card.Root>
					<Card.Header><Card.Title class="text-lg">{text.models.included.title}</Card.Title></Card.Header>
					<Card.Content>
						<dl class="grid gap-6 md:grid-cols-4 md:gap-0 md:divide-x">
							{#each text.models.included.items as item (item.title)}
								<div class="grid content-start gap-1.5 md:px-6 md:first:pl-0 md:last:pr-0">
									<dt class="flex items-center gap-1.5 font-medium"><CheckIcon class="size-3.5" />{item.title}</dt>
									<dd class="text-muted-foreground text-sm leading-6 break-keep">{item.body}</dd>
								</div>
							{/each}
						</dl>
					</Card.Content>
				</Card.Root>
				<p class="text-muted-foreground text-sm break-keep">{text.models.note}</p>
			</div>
		</section>
	</main>

	<LandingFooter />
</div>
