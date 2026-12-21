import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterAll, expect, mock, test } from 'bun:test';
import { Window } from 'happy-dom';
import { act, StrictMode, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';

const win = new Window({ url: 'https://example.test/invites/token' });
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
  for (const [key, d] of original)
    if (d) Object.defineProperty(globalThis, key, d);
    else Reflect.deleteProperty(globalThis, key);
  win.close();
});
const replace = mock((_path: string) => {});
const accept = mock(async (_id: string, _description: unknown) => ({
  landing: { kind: 'project', projectId: 'workspace' },
}));
const base = {
  email_matches_caller: true,
  auto_join: true,
  expired: false,
  accepted_at: null,
  invite_id: 'token',
  initial_role: 'member',
  expires_at: '2030-01-01T00:00:00Z',
  projects: [{ project_id: 'workspace', name: 'Test', role: 'member' }],
};
let description: Record<string, unknown> = base;
mock.module('@kortix/sdk', () => ({
  describeAccountInvite: async () => description,
  acceptAccountInviteAndLand: accept,
  accountInviteLanding: () => ({}),
  declineAccountInvite: async () => {},
}));
mock.module('@kortix/sdk/react', () => ({
  qk: { accounts: { scope: () => ['accounts'] }, projects: { scope: () => ['projects'] } },
}));
mock.module('next/navigation', () => ({
  useRouter: () => ({ replace }),
  useParams: () => ({ inviteId: 'token' }),
}));
mock.module('@/features/providers/auth-provider', () => ({
  useAuth: () => ({ user: { id: 'recipient', email: 'person@example.test' }, isLoading: false }),
}));
mock.module('@/lib/auth/use-signed-out-redirect', () => ({ useSignedOutRedirect: () => {} }));
mock.module('@/lib/auth/perform-sign-out', () => ({ performSignOut: () => {} }));
mock.module('@/lib/supabase/client', () => ({ fetchSamlEnabled: async () => false }));
mock.module('@/lib/auth/session-api', () => ({ authorizeUrl: async () => '' }));
mock.module('@kortix/ui/internal/lib/desktop', () => ({ authRedirectUrl: () => '' }));
mock.module('@kortix/ui/internal/lib/onboarding/use-app-home', () => ({
  useAppHome: () => '/workspaces',
}));
mock.module('@kortix/ui/workspace/project-selector/project-selector-model', () => ({
  inviteLandingPath: (l: { projectId: string }) => '/workspaces/' + l.projectId,
}));
const Wrap = ({ children }: { children?: ReactNode }) => <>{children}</>;
mock.module('@kortix/ui/internal/auth/auth-consent', () => ({
  AuthPendingScreen: Wrap,
  DetailPanel: Wrap,
  DetailRow: Wrap,
  OutcomeTitle: Wrap,
}));
mock.module('@kortix/ui/internal/auth/auth-card-shell', () => ({ AuthFrame: Wrap }));
mock.module('@kortix/ui/internal/auth/auth-primitives', () => ({
  ErrorStrip: Wrap,
  Rise: Wrap,
  StepHeader: Wrap,
}));
mock.module('@kortix/ui/user-avatar', () => ({ UserAvatar: Wrap }));
mock.module('next/link', () => ({ default: Wrap }));
const { default: Page } = await import('./page');
async function render(value: Record<string, unknown>) {
  description = value;
  accept.mockClear();
  replace.mockClear();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const root = createRoot(document.createElement('div'));
  try {
    await act(async () =>
      root.render(
        <StrictMode>
          <QueryClientProvider client={client}>
            <Page />
          </QueryClientProvider>
        </StrictMode>,
      ),
    );
    await act(async () => {
      await new Promise((r) => setTimeout(r, 40));
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 15));
    });
  } finally {
    await act(async () => root.unmount());
    client.clear();
  }
}
test('redeems the verified email link once and opens its target', async () => {
  await render(base);
  expect(accept).toHaveBeenCalledTimes(1);
  expect(replace).toHaveBeenCalledWith('/workspaces/workspace');
});
test('wrong, expired, redeemed and ordinary invitations never auto-submit', async () => {
  for (const change of [
    { email_matches_caller: false, reason: 'wrong_account' },
    { expired: true },
    { accepted_at: '2026-01-01' },
    { auto_join: false },
  ]) {
    await render({ ...base, ...change });
    expect(accept).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
  }
});
