import { expect, test, mock, afterAll } from 'bun:test';
import type { Context, Next } from 'hono';

let admin = false;
let secondFactor = false;
let type = 'supabase';
const assign = mock(async () => ({ results: [] }));
mock.module('../config', () => ({
  config: { KORTIX_RESTRICT_ACCOUNT_CREATION: true },
}));
mock.module('../middleware/auth', () => ({
  supabaseAuth: async (c: Context, next: Next) => {
    c.set('authType', type);
    c.set('userId', 'caller');
    await next();
  },
}));
mock.module('../shared/impersonation', () => ({
  getImpersonationContext: () => null,
}));
const issue = mock(async (_actor:string,_space:string,_email:string|null,_platform:boolean) => ({url:'https://example.test/invites/test'}));
mock.module('../accounts/email-link', () => ({createEmailLink:issue}));
mock.module('../middleware/require-admin', () => ({
  platformAdminStanding: async () => admin && secondFactor ? 'verified' : 'none',
  requireAdmin: async (c: Context, next: Next) => {
    if (!admin || !secondFactor) return c.json({}, 403);
    await next();
  },
}));
mock.module('./workforce', () => ({
  assignPeople: assign,
  workforce: async () => ({ people: [] }),
  ownRequests: async () => [],
  pendingSummary: async () => ({ total: 0 }),
  requestWorkspace: async () => true,
  decideRequest: async () => false,
}));
const { workforceApp: app, registerWorkforceRoutes } =
  await import('./workforce-routes');
registerWorkforceRoutes();
afterAll(() => mock.restore());
const id = '00000000-0000-4000-8000-000000000001';
function post(path: string, body: object) {
  return app.request(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}
test('email links take only a normalized address and workspace, never a client role',async()=>{
 const body={workspace:id,email:' Person@Example.test '};
 expect((await post('/invite-link',{...body,role:'admin'})).status).toBe(400);
 expect((await post('/invite-link',{...body,email:'invalid'})).status).toBe(400);
 expect(issue).not.toHaveBeenCalled();
 expect((await post('/invite-link',body)).status).toBe(201);
 expect(issue).toHaveBeenCalledWith('caller',id,'person@example.test',false);
});

test('a general link requires explicit intent and accepts no role or email', async () => {
  const body = { workspace: id, kind: 'general' };
  for (const bad of [{workspace:id}, {...body,role:'admin'}, {...body,email:'a@example.test'}])
    expect((await post('/invite-link',bad)).status).toBe(400);
  expect((await post('/invite-link', body)).status).toBe(201);
  expect(issue).toHaveBeenLastCalledWith('caller', id, null, false);
});

test('ordinary callers see their own requests only', async () => {
  expect((await app.request('/mine')).status).toBe(200);
  for (const p of ['directory', 'summary'])
    expect((await app.request('/admin/' + p)).status).toBe(403);
  for (const p of ['review', 'assign'])
    expect((await post('/admin/' + p, {})).status).toBe(403);
  expect(
    (await post('/mine', { name: 'Example', requester_id: id })).status,
  ).toBe(400);
  expect((await post('/mine', { name: 'Example' })).status).toBe(201);
});
test('assignment requires the admin gate, valid roles and bounded batches', async () => {
  admin = true;
  const body = { workspace: id, users: [id], role: 'member' };
  expect((await post('/admin/assign', body)).status).toBe(403);
  secondFactor = true;
  for (const invalid of [
    { role: 'owner' },
    { users: [] },
    { users: Array(51).fill(id) },
  ])
    expect((await post('/admin/assign', { ...body, ...invalid })).status).toBe(
      400,
    );
  expect(assign).not.toHaveBeenCalled();
  expect((await post('/admin/assign', body)).status).toBe(200);
  expect(assign).toHaveBeenCalledTimes(1);
  expect((await post('/admin/review', { id, status: 'approved' })).status).toBe(
    409,
  );
  type = 'oauth';
  expect((await app.request('/admin/directory')).status).toBe(403);
});
