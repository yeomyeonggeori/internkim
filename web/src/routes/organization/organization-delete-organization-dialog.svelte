<script lang="ts">
	import * as AlertDialog from '$lib/components/ui/alert-dialog';
	import type { organizationDirectoryText } from './text';
	import type { PageText } from '$lib/i18n/page-text.svelte';

	let {
		organizationName,
		isDeleting,
		text,
		onKeep,
		onDelete
	}: {
		organizationName: string;
		isDeleting: boolean;
		text: PageText<typeof organizationDirectoryText>;
		onKeep: () => void;
		onDelete: () => void | Promise<void>;
	} = $props();
</script>

<AlertDialog.Root open={Boolean(organizationName)} onOpenChange={(nextOpen) => !nextOpen && onKeep()}>
	<AlertDialog.Content data-testid="organization-delete-organization-dialog">
		<AlertDialog.Header>
			<AlertDialog.Title>{text.deleteOrganizationTitle}</AlertDialog.Title>
			<AlertDialog.Description>{organizationName} · {text.deleteOrganizationDescription}</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel type="button" disabled={isDeleting} onclick={onKeep}>{text.keepOrganization}</AlertDialog.Cancel>
			<AlertDialog.Action type="button" variant="destructive" disabled={isDeleting} onclick={() => void onDelete()}>{text.deleteOrganization}</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
