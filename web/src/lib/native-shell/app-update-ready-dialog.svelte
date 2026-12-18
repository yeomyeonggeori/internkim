<script lang="ts">
	import { toast } from 'svelte-sonner';
	import * as AlertDialog from '$lib/components/ui/alert-dialog';
	import { appShellText } from '$lib/i18n/app-shell-text';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { appUpdateReady } from './app-update-ready.svelte';
	import { appUpdate } from './app-update.svelte';

	const text = createPageText(appShellText);

	function relaunch() {
		appUpdateReady.dismiss();
		appUpdate.relaunch().catch((failure: unknown) => {
			console.warn('the updated app did not relaunch', { failure });
			toast.error(text.appUpdateFailed);
		});
	}
</script>

<AlertDialog.Root open={appUpdateReady.isAnnounced} onOpenChange={(open) => !open && appUpdateReady.postpone()}>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>{text.appUpdateReady}</AlertDialog.Title>
			<AlertDialog.Description>{text.appUpdateReadyDetail}</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel type="button">{text.appUpdateLater}</AlertDialog.Cancel>
			<AlertDialog.Action type="button" onclick={relaunch}>{text.appUpdateRelaunch}</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
