import { circleName } from '$lib/data-room/model';
import type { ListedCircle } from '$lib/data-room/schemas';
import type { dataRoomText } from '$lib/data-room/text';
import { currentLocale } from '$lib/i18n/locale.svelte';
import type { PageText } from '$lib/i18n/page-text.svelte';
import { invokeTool } from '$lib/public-api-call';
import { userFacingFailure } from '$lib/user-facing-failure';
import { toast } from 'svelte-sonner';
import type { CompanyCirclesState } from './company-circles-state.svelte';

type CircleDraftText = Pick<PageText<typeof dataRoomText>, 'circleChannelFailed' | 'saveFailed'>;

function editableNameOf(circle: ListedCircle): string {
	return circle.isDefault ? circleName(circle, currentLocale.value) : circle.name;
}

export class CircleDraft {
	id = $state('');
	name = $state('');
	readableCategories = $state.raw<string[]>([]);
	wantsChannel = $state(false);
	isSaving = $state(false);
	errorMessage = $state('');

	readonly isNew: boolean;
	readonly isDefault: boolean;

	private readonly circles: CompanyCirclesState;
	private readonly text: CircleDraftText;

	constructor(circle: ListedCircle | undefined, circles: CompanyCirclesState, text: CircleDraftText) {
		this.isNew = circle === undefined;
		this.isDefault = circle?.isDefault ?? false;
		this.id = circle?.id ?? '';
		this.name = circle ? editableNameOf(circle) : '';
		this.readableCategories = circle?.readableCategories ?? [];
		this.circles = circles;
		this.text = text;
	}

	async save(): Promise<boolean> {
		const { id, name, readableCategories } = this;
		this.isSaving = true;
		this.errorMessage = '';
		try {
			await invokeTool('circle_update', this.isDefault ? { id, readableCategories } : { id, name, readableCategories });
			if (this.isNew && this.wantsChannel) await this.openChannel();
			await this.circles.reload();
			return true;
		} catch (failure) {
			this.errorMessage = userFacingFailure('settings circle editor request failed', failure, { failed: this.text.saveFailed });
			return false;
		} finally {
			this.isSaving = false;
		}
	}

	private async openChannel(): Promise<void> {
		try {
			await invokeTool('circle_channel_add', { circleID: this.id, name: this.name });
		} catch (failure) {
			toast.error(userFacingFailure('settings circle channel switch request failed', failure, { failed: this.text.circleChannelFailed }));
		}
	}
}
