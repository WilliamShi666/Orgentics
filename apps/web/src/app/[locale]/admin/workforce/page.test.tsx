import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterAll, expect, mock, test } from 'bun:test';
import { Window } from 'happy-dom';
import { act, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';

const win = new Window({ url: 'https://example.test' });
const original = new Map<string, PropertyDescriptor | undefined>();
for (const [key, value] of Object.entries({
  window: win,
  document: win.document,
  navigator: win.navigator,
  HTMLElement: win.HTMLElement,
  Node: win.Node,
  IS_REACT_ACT_ENVIRONMENT: true,
})) {
  original.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  Object.defineProperty(globalThis, key, { value, configurable: true });
}
afterAll(() => {
  mock.restore();
  for (const [key, descriptor] of original)
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  win.close();
});
mock.module('@/features/providers/auth-provider', () => ({
  useAuth: () => ({ user: { id: 'operator' } }),
}));
mock.module('../_components/admin-page-shell', () => ({
  AdminPageShell: ({ children }: { children: ReactNode }) => children,
}));
mock.module('@kortix/ui/toast', () => ({ successToast: () => {}, errorToast: () => {} }));
mock.module('next/link', () => ({ default: ({ children }: { children: ReactNode }) => children }));
const write = mock(async (_path: string, _body: unknown) => ({
  results: [
    { id: 'a', status: 'added' },
    { id: 'b', status: 'added' },
  ],
}));
mock.module('@/features/workspace/workforce', () => ({
  useCopy: () => (zh: string) => zh,
  writeWorkforce: write,
  readWorkforce: async () => ({
    people: [
      { id: 'a', email: 'a@example.test', accounts: [] },
      { id: 'b', email: 'b@example.test', accounts: [] },
      { id: 'c', email: 'c@example.test', accounts: ['team'] },
    ],
    spaces: [{ id: 'space', account_id: 'team', name: 'Example' }],
    requests: [{ id: 'req', name: 'Studio', status: 'pending', email: 'a@example.test' }],
  }),
}));
const { default: Page } = await import('./page');
test('only selected people are assigned and approval is a separate decision', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const el = document.createElement('div');
  document.body.append(el);
  const root = createRoot(el);
  const button = (text: string) =>
    Array.from(el.querySelectorAll('button')).find((b) => b.textContent?.includes(text))!;
  const flush = async () =>
    act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
    });
  try {
    await act(async () =>
      root.render(
        <QueryClientProvider client={client}>
          <Page />
        </QueryClientProvider>,
      ),
    );
    await flush();
    expect(el.textContent).toContain('a@example.test');
    expect(el.textContent).not.toContain('c@example.test');
    expect(button('添加成员').disabled).toBe(true);
    const select = el.querySelector('select')!;
    await act(async () => {
      select.value = 'space';
      select.dispatchEvent(new window.Event('change', { bubbles: true }));
    });
    for (const check of Array.from(el.querySelectorAll<HTMLInputElement>('input[type=checkbox]')))
      await act(async () => check.click());
    expect(button('添加成员').textContent).toContain('2/50');
    window.confirm = () => false;
    await act(async () => button('添加成员').click());
    expect(write).not.toHaveBeenCalled();
    window.confirm = () => true;
    await act(async () => button('添加成员').click());
    await flush();
    expect(write).toHaveBeenCalledWith('admin/assign', {
      workspace: 'space',
      users: ['a', 'b'],
      role: 'member',
    });
    await act(async () => button('批准').click());
    await flush();
    expect(write).toHaveBeenCalledWith('admin/review', { id: 'req', status: 'approved' });
    expect(write).toHaveBeenCalledTimes(2);
  } finally {
    await act(async () => root.unmount());
    client.clear();
  }
});
