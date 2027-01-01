import { i18n } from '@/lib/i18n';
import { isListedInIndex, llmsIndex } from '@/lib/llms-index';
import { source } from '@/lib/source';

type DocsPage = (typeof source)['$inferPage'];

async function headingsOf(page: DocsPage): Promise<string[]> {
  const { structuredData } = await page.data.load();
  return structuredData.headings.map((heading) => heading.content);
}

export async function loader() {
  const overview = source.getPage([], i18n.defaultLanguage);
  if (!overview?.data.description) throw new Error('the overview page has no description to introduce the index with');
  const pages = source.getPages(i18n.defaultLanguage).filter((page) => isListedInIndex(page.url));
  const headings = new Map(await Promise.all(pages.map(async (page) => [page.url, await headingsOf(page)] as const)));
  return new Response(llmsIndex('Intern Kim', overview.data.description, source.getPageTree(i18n.defaultLanguage), headings));
}
