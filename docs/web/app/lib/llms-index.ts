import type { Folder, Item, Node, Root } from 'fumadocs-core/page-tree';
import { docsOrigin, pageTextPath } from './shared';

const endpointReference = /^\/(api|tools)\/reference\//;

export type PageSections = ReadonlyMap<string, readonly string[]>;

export function isListedInIndex(pageURL: string): boolean {
  return !endpointReference.test(pageURL);
}

export function llmsIndex(title: string, summary: string, tree: Root, sections: PageSections): string {
  return [
    `# ${title}`,
    '',
    `> ${summary}`,
    '',
    ...tree.children.flatMap((node) => listed(node, sections)),
    '',
    '## Optional',
    '',
    `- [Every endpoint](${docsOrigin}/openapi/en.json): The public API as one OpenAPI document.`,
    '',
  ].join('\n');
}

function listed(node: Node, sections: PageSections): string[] {
  if (node.type === 'separator') return ['', `## ${node.name}`, ''];
  if (node.type === 'folder') return listedFolder(node, sections);
  return listedPage(node, sections);
}

function listedFolder(folder: Folder, sections: PageSections): string[] {
  const overview = folder.index ? listedPage(folder.index, sections) : [];
  return [...overview, ...folder.children.flatMap((node) => listed(node, sections))];
}

function listedPage(page: Item, sections: PageSections): string[] {
  if (!isListedInIndex(page.url)) return [];
  const slugs = page.url.split('/').filter(Boolean);
  const link = `- [${page.name}](${docsOrigin}${pageTextPath(slugs)})`;
  const headings = sections.get(page.url) ?? [];
  const covers = headings.length > 0 ? `Covers: ${headings.join('; ')}.` : '';
  const about = [page.description, covers].filter(Boolean).join(' ');
  return [about ? `${link}: ${about}` : link];
}
