<script lang="ts">
	import GradientAvatar from '$lib/components/gradient-avatar.svelte';
	import { personAvatarSeed } from '$lib/person-avatar-seed';
	import { displayPersonName } from '$lib/person-name.svelte';
	import { personPicture } from '$lib/stores/person-picture.svelte';
	import * as Avatar from '$lib/components/ui/avatar';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { cn } from '$lib/utils';

	let {
		name = '',
		email = '',
		seed = '',
		image = '',
		memberID = '',
		externalID = '',
		isOnline,
		presenceLabel = '',
		initial = '',
		class: className
	}: {
		name?: string;
		email?: string;
		seed?: string;
		image?: string;
		memberID?: string;
		externalID?: string;
		isOnline?: boolean;
		presenceLabel?: string;
		initial?: string;
		class?: string;
	} = $props();

	const identity = $derived({ memberID, email, externalID });
	const avatarSeed = $derived(personAvatarSeed(email, personPicture.seedOf(identity) || seed, name));
	const avatarLabel = $derived(displayPersonName(name) || email || 'Person');
	const hasIdentity = $derived(Boolean(memberID || email || externalID));
	const drawn = $derived(image || personPicture.pictureOf(identity));
	let failedPicture = $state('');
	const isAwaited = $derived(!drawn && hasIdentity && personPicture.isAwaited(identity));
	const showsGradient = $derived(drawn ? failedPicture === drawn : !isAwaited);

	$effect(() => {
		if (hasIdentity) personPicture.start();
	});
</script>

{#snippet avatar(hasPresenceCutout: boolean)}
	<Avatar.Root
		class={cn(
			'size-8 overflow-hidden rounded-full bg-background',
			hasPresenceCutout && 'avatar-presence-cutout',
			className
		)}
		onLoadingStatusChange={(status) => {
			if (status === 'error') failedPicture = drawn;
		}}
	>
		{#if drawn}
			<Avatar.Image src={drawn} alt={avatarLabel} />
		{/if}
		<Avatar.Fallback class="relative size-full rounded-[inherit] bg-transparent p-0">
			{#if showsGradient}
				<GradientAvatar seed={avatarSeed} class="size-full rounded-[inherit]" />
				{#if initial}
					<span aria-hidden="true" class="relative flex size-full items-center justify-center font-bold text-white [text-shadow:0_1px_2px_rgb(0_0_0/0.3)]">{initial}</span>
				{/if}
			{:else}
				<Skeleton aria-hidden="true" class="size-full rounded-[inherit]" />
			{/if}
		</Avatar.Fallback>
	</Avatar.Root>
{/snippet}

{#if isOnline === undefined}
	{@render avatar(false)}
{:else}
	<span class="relative inline-flex shrink-0">
		{@render avatar(true)}
		<span
			data-presence={isOnline ? 'online' : 'offline'}
			class={cn(
				'absolute -right-px -bottom-px size-[38%] rounded-full',
				isOnline ? 'bg-success' : 'bg-muted-foreground'
			)}
		></span>
		<span class="sr-only">{presenceLabel}</span>
	</span>
{/if}

<style>
	:global([data-slot='avatar'].avatar-presence-cutout) {
		-webkit-mask-image:
			linear-gradient(#000, #000),
			radial-gradient(circle closest-side, #000 calc(100% - 0.5px), transparent 100%);
		mask-image:
			linear-gradient(#000, #000),
			radial-gradient(circle closest-side, #000 calc(100% - 0.5px), transparent 100%);
		-webkit-mask-size:
			100% 100%,
			calc(38% + 3px) calc(38% + 3px);
		mask-size:
			100% 100%,
			calc(38% + 3px) calc(38% + 3px);
		-webkit-mask-position:
			0 0,
			right -2.5px bottom -2.5px;
		mask-position:
			0 0,
			right -2.5px bottom -2.5px;
		-webkit-mask-repeat: no-repeat;
		mask-repeat: no-repeat;
		-webkit-mask-composite: xor;
		mask-composite: exclude;
	}
</style>
