const anthropicModelName = /^claude-(opus|sonnet|haiku)-(\d+)(?:-(\d{1,2}))?$/;

export function openRouterModelOf(model: string): string {
	const named = anthropicModelName.exec(model);
	if (!named) return model;
	const [, family, major, minor] = named;
	const version = minor === undefined ? major : `${major}.${minor}`;
	return `anthropic/claude-${family}-${version}`;
}
