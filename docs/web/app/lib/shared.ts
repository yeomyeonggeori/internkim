export const appName: Record<string, string> = { en: 'internkim', ko: '김인턴' };
export const docsOrigin = 'https://docs.intern.kim';
export const docsRoute = '/';
export const docsImageRoute = '/og/docs';
export const docsContentRoute = '/llms.mdx/docs';

export function pageTextPath(slugs: string[]): string {
  return [docsContentRoute, ...slugs, 'content.md'].join('/');
}

export const gitConfig = {
  user: 'yeomyeonggeori',
  repo: 'internkim',
  branch: 'main',
};
