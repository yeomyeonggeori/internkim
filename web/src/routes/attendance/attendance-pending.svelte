<script lang="ts">
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { attendanceText } from './text';

	const text = createPageText(attendanceText);
</script>

<div role="status" aria-busy="true" class="sr-only" data-testid="attendance-pending">{text.loading}</div>
