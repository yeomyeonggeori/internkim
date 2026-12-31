<script lang="ts">
	import type { ConnectedBox } from '$lib/company/box';
	import { Badge } from '$lib/components/ui/badge';
	import { Button } from '$lib/components/ui/button';
	import { confirmDelete } from '$lib/components/ui/confirm-delete-dialog';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import CloudIcon from '@lucide/svelte/icons/cloud';
	import MonitorIcon from '@lucide/svelte/icons/monitor';
	import SettingsRow from '../settings-row.svelte';
	import BoxAdminPassword from './box-admin-password.svelte';
	import type { BoxList } from './box-list-state.svelte';
	import { exactMoment, timeSince } from './box-moment';
	import BoxPlacement from './box-placement.svelte';
	import { shortBoxName } from './box-step';
	import BoxWifiChange from './box-wifi-change.svelte';
	import RowLine from './row-line.svelte';
	import { hostSetupText } from './text';

	let { list, box }: { list: BoxList; box: ConnectedBox } = $props();

	const text = createPageText(hostSetupText);
	const title = $derived(box.isCloudKim ? text.cloudKim : (box.hostName ?? text.foundBox));
	const shortName = $derived(shortBoxName(box.publicKey));
	const hasRowsOfItsOwn = $derived(list.step === 'connected' && !box.isCloudKim);
	const disconnectDescription = $derived(
		list.stopsTheAgent(box) ? `${text.disconnectDescription} ${text.disconnectStopsTheAgent}` : text.disconnectDescription
	);
	const removal = $derived(
		box.isCloudKim
			? { action: text.cloudKimRemove, title: text.cloudKimRemoveTitle, description: text.cloudKimRemoveDescription }
			: { action: text.disconnect, title: text.disconnectTitle, description: disconnectDescription }
	);
	const facts = $derived([list.statusOf(box), hasRowsOfItsOwn ? '' : box.site].filter((fact) => fact !== ''));

	function askToDisconnect() {
		confirmDelete({
			title: removal.title,
			description: removal.description,
			confirm: { text: removal.action },
			cancel: { text: text.cancel },
			onConfirm: () => list.disconnect(box)
		});
	}

	function lastSeen(isoTime: string): string {
		return text.lastSeen.replace('{when}', timeSince(isoTime, list.readAt, currentLocale.value, text.justNow));
	}
</script>

<div role="group" aria-label="{title} {shortName}">
	<SettingsRow icon={box.isCloudKim ? CloudIcon : MonitorIcon} {title}>
		{#snippet tags()}<Badge variant="secondary">{list.readinessOf(box)}</Badge>{/snippet}
		{#snippet details()}
			<RowLine>
				<code class="font-mono text-xs">{shortName}</code>{facts.map((fact) => ` · ${fact}`).join('')}
				{#if box.lastSeenAt}· <time datetime={box.lastSeenAt} title={exactMoment(box.lastSeenAt)}>{lastSeen(box.lastSeenAt)}</time>{/if}
			</RowLine>
		{/snippet}
		{#snippet control()}
			<Button
				variant="outline"
				class="text-destructive hover:text-destructive"
				aria-label={list.actionOn(box, removal.action)}
				onclick={askToDisconnect}
			>
				{removal.action}
			</Button>
		{/snippet}
	</SettingsRow>
	{#if hasRowsOfItsOwn}
		<BoxPlacement {list} {box} />
		<BoxWifiChange {box} changeLabel={list.actionOn(box, text.wifiChange)} />
		<BoxAdminPassword {box} changeLabel={list.actionOn(box, text.adminPasswordChange)} />
	{/if}
</div>
