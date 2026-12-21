import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { WorkspaceAccessRequests } from './workspace-access-requests';

function render(canManage: boolean) {
  const client = new QueryClient();
  return renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <WorkspaceAccessRequests workspaceId="synthetic-workspace" canManage={canManage} />
    </QueryClientProvider>,
  );
}

test('the approval queue does not offer a misleading share button', () => {
  const html = render(true);
  expect(html).not.toContain('Copy request link');
  expect(html).toContain('workspace-access-requests');
  expect(html).not.toContain('<ul');
});

test('a viewer without member management sees no request controls', () => {
  expect(render(false)).toBe('');
});
