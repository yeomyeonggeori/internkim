<script lang="ts">
	import { cn } from '$lib/utils';
	import { fileTypeOf } from './file-types';

	let { name, class: className }: { name: string; class?: string } = $props();

	const fileType = $derived(fileTypeOf(name));
</script>

<!-- Geometry and sizing from ReUI File Type (MIT), https://reui.io/components/file-type -->
<span
	aria-hidden="true"
	data-slot="file-type-icon"
	class={cn(
		'@container relative inline-block size-10 shrink-0 align-middle leading-none select-none [--file-type-foreground:white]',
		fileType.color,
		className
	)}
>
	<svg
		viewBox="0 0 24 24"
		fill="none"
		stroke-linecap="round"
		stroke-linejoin="round"
		class="absolute inset-0 size-full overflow-visible [stroke-width:max(1px,2.5cqw)] [--file-type-outline:color-mix(in_oklab,var(--muted-foreground)_40%,transparent)] @max-[21px]:[--file-type-outline:color-mix(in_oklab,var(--muted-foreground)_65%,transparent)]"
	>
		<path
			vector-effect="non-scaling-stroke"
			d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h7.586a2 2 0 0 1 1.414.586l4.414 4.414A2 2 0 0 1 20 8.414V20a2 2 0 0 1-2 2Z"
			class="stroke-(--file-type-outline)"
		/>
		<path d="M14 2.043a2 2 0 0 1 1 .543L19.414 7a2 2 0 0 1 .544 1H15a1 1 0 0 1-1-1Z" class="fill-white" />
		<path vector-effect="non-scaling-stroke" d="M14 2v5a1 1 0 0 0 1 1h5" class="stroke-(--file-type-outline)" />
	</svg>
	{#if fileType.label}
		<span
			style:--file-type-chars={fileType.label.length}
			class="absolute top-[45%] left-[5%] flex h-[35%] max-w-[95%] items-center justify-center overflow-hidden rounded-[10cqw] bg-current px-[7cqw] text-[length:min(24cqw,calc((95cqw-14cqw)/(var(--file-type-chars)*0.72)))] font-medium whitespace-nowrap @max-[21px]:top-[40%] @max-[21px]:h-[45%] @max-[21px]:px-[4cqw] @max-[21px]:text-[length:min(32.5cqw,5.8px,calc(87cqw/(var(--file-type-chars)*0.88)))] @max-[21px]:font-semibold"
		>
			<span class="shrink-0 truncate py-[0.25em] text-(--file-type-foreground) [text-box:trim-both_cap_alphabetic]">{fileType.label}</span>
		</span>
	{/if}
</span>
