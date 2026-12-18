import type { BlockablePartner } from '$lib/messenger/blocked-direct-messages';

export class BlockConfirmation {
	isOpen = $state(false);
	partner = $state<BlockablePartner | undefined>(undefined);

	ask = (partner: BlockablePartner | undefined): void => {
		if (!partner) return;
		this.partner = partner;
		this.isOpen = true;
	};
}
