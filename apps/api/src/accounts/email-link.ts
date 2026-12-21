import { sql } from 'drizzle-orm';
import { accountRoleFor } from '../iam/read-models';
import { resolveAccountIdentityByEmail } from '../iam/account-identity';
import { db } from '../shared/db';
import { buildInviteUrl } from './email';

// Nonempty bootstrap grants defer the membership until the invite is redeemed.
// Only a server-created, single ordinary workspace grant can opt into automatic redemption.
export function isEmailLink(invite: {
  initialRole: string;
  bootstrapGrants: unknown[] | null;
}) {
  const grants = invite.bootstrapGrants;
  if (invite.initialRole !== 'member' || grants?.length !== 1) return false;
  const g = grants[0] as Record<string, unknown> | null;
  return (
    g?.email_link === true &&
    g.role === 'member' &&
    typeof g.project_id === 'string'
  );
}

export async function createEmailLink(
  actor: string,
  workspace: string,
  email: string | null,
  platform: boolean,
) {
  const [space] = await db.execute(sql`select account_id from kortix.projects
 where project_id=${workspace}::uuid and status='active' and not split_pending`);
  if (!space) return { error: 'unavailable' } as const;
  const account = String(space.account_id);
  if (!platform) {
    const role = await accountRoleFor(account, actor);
    if (role !== 'admin' && role !== 'owner')
      return { error: 'forbidden' } as const;
  }
  if (email === null) {
    // A unique non-address keeps these out of email matching, delivery and auto-claim.
    // The random invite_id, not this internal key, is the bearer capability.
    const [row] = await db.execute(sql`insert into kortix.account_invitations
      (account_id,email,invited_by,initial_role,bootstrap_grants,expires_at)
      values (${account}::uuid,'guest:' || gen_random_uuid()::text,${actor}::uuid,'member',
        jsonb_build_array(jsonb_build_object('project_id',${workspace}::text,'role','member','general_link',true)),
        now()+interval '3 hours') returning invite_id,expires_at`);
    return { url: buildInviteUrl(String(row.invite_id)), expires_at: row.expires_at };
  }
  const identity = await resolveAccountIdentityByEmail(account, email);
  if (identity.ambiguous) return { error: 'ambiguous' } as const;
  if (identity.userId && (await accountRoleFor(account, identity.userId)))
    return { error: 'member' } as const;
  // Never replace pending mail or directory grants. Rotate the UUID on reissue
  // so a previously accepted or expired URL cannot be used for the new invite.
  const [row] =
    await db.execute(sql`insert into kortix.account_invitations as old
 (account_id,email,invited_by,initial_role,bootstrap_grants,expires_at)
 values (${account}::uuid,${email},${actor}::uuid,'member',
 jsonb_build_array(jsonb_build_object('project_id',${workspace}::text,'role','member','email_link',true)),now()+interval '3 hours')
 on conflict (account_id,email) do update set invite_id=excluded.invite_id,
 invited_by=excluded.invited_by,initial_role=excluded.initial_role,bootstrap_grants=excluded.bootstrap_grants,
 created_at=now(),expires_at=excluded.expires_at,accepted_at=null,accepted_by_user_id=null
 where old.accepted_at is not null or (old.expires_at<=now() and old.bootstrap_grants @> '[{"email_link":true}]'::jsonb)
 returning invite_id,expires_at`);
  if (!row) return { error: 'pending' } as const;
  return {
    url: buildInviteUrl(String(row.invite_id)),
    expires_at: row.expires_at,
  };
}

export function generalTarget(invite: {
  email: string; initialRole: string; bootstrapGrants: unknown[] | null;
}) {
  if (!invite.email.startsWith('guest:') || invite.initialRole !== 'member' ||
      invite.bootstrapGrants?.length !== 1) return null;
  const g = invite.bootstrapGrants[0] as Record<string, unknown> | null;
  return g?.general_link === true && g.role === 'member' && typeof g.project_id === 'string'
    ? g.project_id : null;
}

export async function verifiedRecipient(userId: string, email: string) {
  const [row] = await db.execute(sql`select 1 from auth.users where id=${userId}::uuid
    and lower(trim(email))=${email} and email_confirmed_at is not null and deleted_at is null
    and (banned_until is null or banned_until <= now())`);
  return !!row;
}
