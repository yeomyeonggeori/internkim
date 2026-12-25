<script lang="ts">
	import type { ComponentProps } from 'svelte';
	import SettingsTable from './settings-table.svelte';

	let table: ComponentProps<typeof SettingsTable> = $props();
</script>

<div class="[&_table]:min-w-104"><SettingsTable {...table} /></div>
