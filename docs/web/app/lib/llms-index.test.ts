import { expect, test } from 'bun:test';
import type { Root } from 'fumadocs-core/page-tree';
import { llmsIndex } from './llms-index';

const tree: Root = {
  name: 'Docs',
  children: [
    { type: 'page', name: 'Overview', url: '/', description: 'What it is.' },
    { type: 'separator', name: 'Build' },
    {
      type: 'folder',
      name: 'API',
      index: { type: 'page', name: 'API overview', url: '/api', description: 'A token belongs to a person.' },
      children: [
        { type: 'page', name: 'Driving the agent', url: '/api/agent' },
        {
          type: 'folder',
          name: 'Every endpoint',
          children: [{ type: 'page', name: 'task_add', url: '/api/reference/task/task_add', description: 'Add a task.' }],
        },
      ],
    },
  ],
};

const index = llmsIndex('Sample', 'A sample product.', tree, new Map([['/api', ['Getting a token', 'Errors']]]));

test('every page is one line that links to its text', () => {
  expect(index).toContain('- [Overview](https://docs.intern.kim/llms.mdx/docs/content.md): What it is.');
  expect(index).toContain('- [API overview](https://docs.intern.kim/llms.mdx/docs/api/content.md): A token belongs to a person. Covers: Getting a token; Errors.');
  expect(index).toContain('- [Driving the agent](https://docs.intern.kim/llms.mdx/docs/api/agent/content.md)');
  expect(index).toContain('## Build');
});

test('the generated endpoint pages are left to the OpenAPI document', () => {
  expect(index).not.toContain('task_add');
  expect(index).toContain('https://docs.intern.kim/openapi/en.json');
});
