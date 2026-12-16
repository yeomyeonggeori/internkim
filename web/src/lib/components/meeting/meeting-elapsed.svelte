<script lang="ts">
	let { startedAt }: { startedAt: Date } = $props();

	let now = $state(Date.now());
	const elapsed = $derived(elapsedOf(Math.max(0, now - startedAt.getTime())));

	$effect(() => {
		const timer = setInterval(() => (now = Date.now()), 1000);
		return () => clearInterval(timer);
	});

	function elapsedOf(milliseconds: number): string {
		const totalSeconds = Math.floor(milliseconds / 1000);
		const hours = Math.floor(totalSeconds / 3600);
		const minutes = Math.floor((totalSeconds % 3600) / 60);
		const seconds = String(totalSeconds % 60).padStart(2, '0');
		return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${seconds}` : `${minutes}:${seconds}`;
	}
</script>

<time class="tabular-nums">{elapsed}</time>
