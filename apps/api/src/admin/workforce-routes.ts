import { z } from '@hono/zod-openapi';
import { config } from '../config';
import { supabaseAuth } from '../middleware/auth';
import { createEmailLink } from '../accounts/email-link';
import {
  platformAdminStanding,
  requireAdmin,
} from '../middleware/require-admin';
import { makeOpenApiApp } from '../openapi';
import { getImpersonationContext } from '../shared/impersonation';
import type { AppEnv } from '../types';
import {
  assignPeople,
  decideRequest,
  ownRequests,
  pendingSummary,
  requestWorkspace,
  workforce,
} from './workforce';

export const workforceApp = makeOpenApiApp<AppEnv>();
const allocation = z
  .object({
    workspace: z.string().uuid(),
    users: z.array(z.string().uuid()).min(1).max(50),
    role: z.enum(['member', 'manager', 'admin']),
  })
  .strict();
const decision = z
  .object({ id: z.string().uuid(), status: z.enum(['approved', 'rejected']) })
  .strict();

export function registerWorkforceRoutes() {
  const app = workforceApp;
  app.use('*', supabaseAuth, async (c, next) => {
    c.header('Cache-Control', 'private, no-store');
    if (
      !config.KORTIX_RESTRICT_ACCOUNT_CREATION ||
      c.get('authType') !== 'supabase' ||
      getImpersonationContext()
    )
      return c.json({ error: 'Unavailable' }, 403);
    await next();
  });
  app.post('/invite-link', async (c) => {
    if (config.ENABLE_EMAIL_AUTOCONFIRM)
      return c.json({ error: 'verification_required' }, 403);
    const data = z.union([
      z.object({ workspace: z.string().uuid(), email: z.string().trim().email().max(255).toLowerCase() }).strict(),
      z.object({ workspace: z.string().uuid(), kind: z.literal('general') }).strict(),
    ])
      .safeParse(await c.req.json().catch(() => null));
    if (!data.success) return c.json({ error: 'invalid' }, 400);
    const result = await createEmailLink(
      c.get('userId'),
      data.data.workspace,
      'email' in data.data ? data.data.email : null,
      (await platformAdminStanding(c)) === 'verified',
    );
    if ('error' in result) {
      if (result.error === 'forbidden' || result.error === 'unavailable')
        return c.json({ error: 'Forbidden' }, 403);
      return c.json({ conflict: result.error });
    }
    return c.json(result, 201);
  });
  app.get('/mine', async (c) =>
    c.json({ requests: await ownRequests(c.get('userId')) }),
  );
  app.post('/mine', async (c) => {
    const data = z
      .object({ name: z.string().trim().min(1).max(80) })
      .strict()
      .safeParse(await c.req.json().catch(() => null));
    if (!data.success) return c.json({ error: 'Invalid workspace name' }, 400);
    return (await requestWorkspace(c.get('userId'), data.data.name))
      ? c.json({ ok: true }, 201)
      : c.json({ error: 'Verify email or check pending request' }, 409);
  });
  app.use('/admin/*', requireAdmin);
  app.get('/admin/summary', async (c) => c.json(await pendingSummary()));
  app.get('/admin/directory', async (c) => c.json(await workforce()));
  app.post('/admin/assign', async (c) => {
    const data = allocation.safeParse(await c.req.json().catch(() => null));
    if (!data.success) return c.json({ error: 'Invalid assignment' }, 400);
    const { workspace, users, role } = data.data;
    const result = await assignPeople(c.get('userId'), workspace, users, role);
    return result
      ? c.json(result)
      : c.json({ error: 'Unavailable workspace' }, 404);
  });
  app.post('/admin/review', async (c) => {
    const data = decision.safeParse(await c.req.json().catch(() => null));
    if (!data.success) return c.json({ error: 'Invalid decision' }, 400);
    return (await decideRequest(
      c.get('userId'),
      data.data.id,
      data.data.status,
    ))
      ? c.json({ ok: true })
      : c.json({ error: 'Already reviewed' }, 409);
  });
}
