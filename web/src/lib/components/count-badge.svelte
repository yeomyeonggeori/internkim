<script lang="ts">
	import UnreadBadge, { type UnreadBadgeTone } from '$lib/components/unread-badge.svelte';
	import type { BadgeVariant } from '$lib/components/ui/badge';
	import type { Snippet } from 'svelte';

	let {
		count,
		label,
		icon,
		variant = 'outline'
	}: {
		count: number;
		label?: string;
		icon?: Snippet;
		variant?: BadgeVariant;
	} = $props();

	const tone = $derived<UnreadBadgeTone>(
		variant === 'destructive' ? 'destructive' : variant === 'outline' ? 'outline' : 'muted'
	);
</script>

<UnreadBadge label={String(count)} {tone} {icon} aria-label={label} />
