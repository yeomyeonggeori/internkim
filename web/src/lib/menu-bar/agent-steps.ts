export type StepKind = 'browse' | 'search' | 'read' | 'file' | 'message' | 'calendar' | 'working';

const namespaceKinds: Record<string, StepKind> = {
	browser: 'browse',
	web: 'browse',
	file: 'file',
	dataroom: 'file',
	workspace: 'file',
	office: 'file',
	message: 'message',
	mail: 'message',
	channel: 'message',
	event: 'calendar',
	calendar: 'calendar'
};

const verbKinds: Record<string, StepKind> = {
	search: 'search',
	read: 'read',
	get: 'read',
	list: 'read',
	fetch: 'read'
};

const toolNameShape = /^[a-z][a-z0-9_]*/;

export function stepKindOf(stepTitle: string): StepKind {
	const toolName = toolNameShape.exec(stepTitle.trim())?.[0] ?? '';
	const [namespace = '', ...verbs] = toolName.split('_');
	const verb = verbs.at(-1) ?? '';
	if (verbKinds[verb] === 'search') return 'search';
	return namespaceKinds[namespace] ?? verbKinds[verb] ?? 'working';
}

export function currentStepOf(work: unknown): string | undefined {
	if (typeof work !== 'object' || work === null || !('steps' in work) || !Array.isArray(work.steps)) return undefined;
	const running = work.steps.filter(isRunningStep);
	return running.at(-1)?.title;
}

function isRunningStep(step: unknown): step is { title: string } {
	if (typeof step !== 'object' || step === null) return false;
	if (!('status' in step) || step.status !== 'in_progress') return false;
	return 'title' in step && typeof step.title === 'string' && step.title !== '';
}
