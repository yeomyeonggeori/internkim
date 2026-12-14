export type ActivityName = 'reading' | 'clicking' | 'typing' | 'choosing' | 'scrolling' | 'opening' | 'waiting' | 'working';

const activityByCommand: Record<string, ActivityName> = {
	snapshot: 'reading',
	get: 'reading',
	is: 'reading',
	screenshot: 'reading',
	console: 'reading',
	errors: 'reading',
	frame: 'reading',
	click: 'clicking',
	dblclick: 'clicking',
	find: 'clicking',
	type: 'typing',
	fill: 'typing',
	press: 'typing',
	keyboard: 'typing',
	select: 'choosing',
	check: 'choosing',
	uncheck: 'choosing',
	scroll: 'scrolling',
	scrollintoview: 'scrolling',
	open: 'opening',
	back: 'opening',
	forward: 'opening',
	reload: 'opening',
	tab: 'opening',
	wait: 'waiting'
};

export function activityOf(command: string): ActivityName {
	return activityByCommand[command] ?? 'working';
}
