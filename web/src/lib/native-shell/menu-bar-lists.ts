import { z } from 'zod';

export const menuBarSectionsEvent = 'menu-bar://sections';

export const menuBarIconEvent = 'menu-bar://icon';

export const menuBarOpenEvent = 'menu-bar://open';

export type MenuBarTone = 'quiet' | 'accent' | 'urgent';

export type MenuBarMarker =
	| { kind: 'dot'; isFilled: boolean }
	| { kind: 'badge'; text: string; tone: MenuBarTone }
	| { kind: 'time'; text: string; tone: MenuBarTone };

export type MenuBarNote = { text: string; tone: MenuBarTone };

export type MenuBarRow = {
	id: string;
	marker: MenuBarMarker;
	title: string;
	isStrong: boolean;
	note: MenuBarNote | null;
	detail: string | null;
};

const menuBarSectionIDs = ['runs', 'work', 'events'] as const;

export type MenuBarSectionID = (typeof menuBarSectionIDs)[number];

export type MenuBarSection = {
	id: MenuBarSectionID;
	title: string;
	seeAll: string | null;
	emptyText: string | null;
	rows: MenuBarRow[];
};

export type MenuBarSections = { sections: MenuBarSection[] };

export type MenuBarIcon = { hasUnread: boolean; isWorking: boolean };

export type MenuBarListEvents = {
	listen: (event: string, handler: (payload: unknown) => void) => Promise<() => void>;
	emit: (event: string, payload: MenuBarSections | MenuBarIcon) => Promise<void>;
};

export const noMenuBarSections: MenuBarSections = { sections: [] };

export const quietMenuBarIcon: MenuBarIcon = { hasUnread: false, isWorking: false };

const openRequestSchema = z.strictObject({
	section: z.enum(menuBarSectionIDs),
	rowID: z.string().nullable()
});

export type MenuBarOpen = z.infer<typeof openRequestSchema>;

export function menuBarOpenOf(payload: unknown): MenuBarOpen | null {
	const request = openRequestSchema.safeParse(payload);
	return request.success ? request.data : null;
}
