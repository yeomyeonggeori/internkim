<script lang="ts">
	import * as AlertDialog from '$lib/components/ui/alert-dialog';
	import type { AdminPageText } from './admin-types';

	type Props = {
		open?: boolean;
		title: string;
		description: string;
		text: AdminPageText['attendanceSettings'];
		onConfirm: () => void;
	};

	let { open = $bindable(false), title, description, text, onConfirm }: Props = $props();

	function confirm(): void {
		open = false;
		onConfirm();
	}
</script>

<AlertDialog.Root bind:open>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>{title}</AlertDialog.Title>
			<AlertDialog.Description>{description}</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel>{text.cancel}</AlertDialog.Cancel>
			<AlertDialog.Action onclick={confirm}>{text.expiryConfirmationSave}</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
