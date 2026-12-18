import type { TaskStatusIconName } from '../../routes/task/task-status-style';
import { z } from 'zod';

export const menuBarSectionsEvent = 'menu-bar://sections';

export const menuBarIconEvent = 'menu-bar://icon';

export const menuBarOpenEvent = 'menu-bar://open';

export const menuBarStopEvent = 'menu-bar://stop';

export type MenuBarTone = 'quiet' | 'accent' | 'urgent';

export type MenuBarBadgeVariant = 'default' | 'secondary' | 'destructive' | 'outline';

export type MenuBarRowIcon = TaskStatusIconName | 'alert' | 'spinner';

export type MenuBarMarker =
	| { kind: 'dot'; isFilled: boolean; icon: MenuBarRowIcon }
	| { kind: 'badge'; text: string; tone: MenuBarTone; variant: MenuBarBadgeVariant; icon: MenuBarRowIcon }
	| { kind: 'time'; text: string; endText: string | null; tone: MenuBarTone };

export type MenuBarNote = { text: string; tone: MenuBarTone };

export type MenuBarRow = {
	id: string;
	marker: MenuBarMarker;
	title: string;
	isStrong: boolean;
	note: MenuBarNote | null;
	detail: string | null;
	startedAt?: number;
	canStop?: boolean;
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

export type MenuBarIcon = { hasUnread: boolean };

export type MenuBarListEvents = {
	listen: (event: string, handler: (payload: unknown) => void) => Promise<() => void>;
	emit: (event: string, payload: MenuBarSections | MenuBarIcon) => Promise<void>;
};

const noMenuBarSections: MenuBarSections = { sections: [] };

const quietMenuBarIcon: MenuBarIcon = { hasUnread: false };

export function sendToMenuBar(events: Pick<MenuBarListEvents, 'emit'>, event: string, payload: MenuBarSections | MenuBarIcon): void {
	events.emit(event, payload).catch((failure: unknown) => console.warn('the menu bar did not take what the page sent', { event, failure }));
}

export function emptyMenuBarLists(events: Pick<MenuBarListEvents, 'emit'>): void {
	sendToMenuBar(events, menuBarSectionsEvent, noMenuBarSections);
	sendToMenuBar(events, menuBarIconEvent, quietMenuBarIcon);
}

const openRequestSchema = z.strictObject({
	section: z.enum(menuBarSectionIDs),
	rowID: z.string().nullable()
});

export type MenuBarOpen = z.infer<typeof openRequestSchema>;

export function menuBarOpenOf(payload: unknown): MenuBarOpen | null {
	const request = openRequestSchema.safeParse(payload);
	return request.success ? request.data : null;
}

const stopRequestSchema = z.strictObject({ rowID: z.string().min(1) });

export type MenuBarStop = z.infer<typeof stopRequestSchema>;

export function menuBarStopOf(payload: unknown): MenuBarStop | null {
	const request = stopRequestSchema.safeParse(payload);
	return request.success ? request.data : null;
}
