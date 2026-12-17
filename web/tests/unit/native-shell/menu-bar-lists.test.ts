import { expect, test } from 'bun:test';
import { emptyMenuBarLists, menuBarIconEvent, menuBarSectionsEvent } from '../../../src/lib/native-shell/menu-bar-lists';

test('emptying the menu bar removes every section and quiets the icon', () => {
	const sent: [string, unknown][] = [];
	emptyMenuBarLists({
		emit: async (event, payload) => {
			sent.push([event, payload]);
		}
	});
	expect(sent).toEqual([
		[menuBarSectionsEvent, { sections: [] }],
		[menuBarIconEvent, { hasUnread: false, isWorking: false }]
	]);
});
