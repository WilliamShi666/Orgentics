import { sql } from 'drizzle-orm';
import { db, withDbTransaction } from '../shared/db';
import { emailTrustedSql } from '../iam/email-trust';
import { addWorkspaceMember } from '../iam/workspace-members';

const verified = sql`u.email_confirmed_at is not null and u.email is not null and u.deleted_at is null
  and (u.banned_until is null or u.banned_until < now()) and ${emailTrustedSql(sql`u`)}`;
const active = sql`p.status = 'active' and not p.split_pending`;
const unassigned = sql`not exists (select 1 from kortix.account_members m where m.user_id=u.id)`;

export async function pendingSummary() {
  const [row] = await db.execute(sql`select count(*)::int as total,
    max(u.email_confirmed_at) as latest,
    (select count(*)::int from kortix.workspace_creation_requests where status='pending') as requests
    from auth.users u where ${verified} and ${unassigned}`);
  return row;
}

export async function workforce() {
  const [people, spaces, requests] = await Promise.all([
    db.execute(sql`select u.id,u.email,array(select m.account_id from kortix.account_members m where m.user_id=u.id) as accounts
      from auth.users u where ${verified} order by ${unassigned} desc, u.email_confirmed_at desc`),
    db.execute(
      sql`select p.project_id as id,p.name,p.account_id from kortix.projects p where ${active} order by p.name`,
    ),
    db.execute(sql`select r.id,r.name,u.email,r.status,r.created_at from kortix.workspace_creation_requests r
      join auth.users u on u.id=r.requester_id where ${verified}
      order by (r.status='pending') desc,r.created_at desc limit 100`),
  ]);
  return { people, spaces, requests };
}

export async function assignPeople(
  actor: string,
  space: string,
  users: string[],
  role: 'member' | 'manager' | 'admin',
) {
  const [target] = await db.execute(
    sql`select p.account_id from kortix.projects p where ${active} and p.project_id=${space}::uuid`,
  );
  if (!target) return null;
  const account = String(target.account_id);
  const results = [];
  for (const id of new Set(users)) {
    try {
      const status = await withDbTransaction(async () => {
        await db.execute(
          sql`select pg_advisory_xact_lock(hashtextextended(${account} || ':' || ${id}, 0))`,
        );
        const [eligible] = await db.execute(
          sql`select u.id from auth.users u where u.id=${id}::uuid and ${verified}`,
        );
        if (!eligible) {
          return 'ineligible';
        }
        const result = await addWorkspaceMember(account, id, role, [], {
          grantedBy: actor,
          keepExistingRole: true,
        });
        await db.execute(sql`update kortix.project_access_requests set status='approved', updated_at=now(), reviewed_at=now(), reviewed_by=${actor}::uuid
        where requester_user_id=${id}::uuid and project_id=${space}::uuid and status='pending'`);
        return result.created ? 'added' : 'existing';
      });
      results.push({ id, status });
    } catch {
      results.push({ id, status: 'failed' });
    }
  }
  return { results };
}

export async function requestWorkspace(actor: string, name: string) {
  const [row] =
    await db.execute(sql`insert into kortix.workspace_creation_requests(requester_id,name)
    select u.id,${name} from auth.users u where u.id=${actor}::uuid and ${verified}
    on conflict do nothing returning id`);
  return Boolean(row);
}

export async function ownRequests(actor: string) {
  return db.execute(sql`select name,status from kortix.workspace_creation_requests
    where requester_id=${actor}::uuid order by created_at desc limit 1`);
}

export async function decideRequest(
  actor: string,
  id: string,
  status: 'approved' | 'rejected',
) {
  const [row] =
    await db.execute(sql`update kortix.workspace_creation_requests set status=${status},
    reviewer_id=${actor}::uuid, reviewed_at=now() where id=${id}::uuid and status='pending' returning id`);
  return Boolean(row);
}
