'use client';
import { useAuth } from '@/features/providers/auth-provider';
import { readWorkforce, useCopy, writeWorkforce } from '@/features/workspace/workforce';
import { Button } from '@kortix/ui/button';
import { Input } from '@kortix/ui/input';
import { errorToast, successToast } from '@kortix/ui/toast';
import { useMutation, useQuery } from '@tanstack/react-query';
import { EmailInviteLink } from '@/components/iam/email-invite-link';
import Link from 'next/link';
import { useState } from 'react';
import { AdminPageShell } from '../_components/admin-page-shell';

type Directory = {
  people: { id: string; email: string; accounts: string[] }[];
  spaces: { id: string; account_id: string; name: string }[];
  requests: { id: string; email: string; name: string; status: string }[];
};
export default function WorkforcePage() {
  const t = useCopy();
  const { user } = useAuth();
  const [workspace, setWorkspace] = useState('');
  const [role, setRole] = useState('member');
  const [all, setAll] = useState(false);
  const [filter, setFilter] = useState('');
  const [checked, setChecked] = useState<string[]>([]);
  const directory = useQuery({
    queryKey: ['workforce-directory', user?.id],
    enabled: !!user,
    queryFn: () => readWorkforce<Directory>('admin/directory'),
    refetchInterval: 30000,
    retry: false,
    gcTime: 0,
  });
  const { spaces = [], people = [], requests = [] } = directory.data ?? {};
  const target = spaces.find((s) => s.id === workspace);
  const visible = people.filter(
    (p) =>
      (all || p.accounts.length === 0) &&
      p.email.toLowerCase().includes(filter.trim().toLowerCase()),
  );
  const selected = visible.filter(
    (p) => checked.includes(p.id) && target && !p.accounts.includes(target.account_id),
  );
  const assign = useMutation({
    mutationFn: () =>
      writeWorkforce<{ results: { id: string; status: string }[] }>('admin/assign', {
        workspace,
        users: selected.map((p) => p.id),
        role,
      }),
    onSuccess: ({ results }) => {
      const failed = results.filter((r) => !['added', 'existing'].includes(r.status));
      setChecked(failed.map((r) => r.id));
      const n = results.filter((r) => r.status === 'added').length;
      if (failed.length)
        errorToast(
          t(`新增 ${n} 人，${failed.length} 人需复核`, `${n} added, ${failed.length} need review`),
        );
      else
        successToast(
          t(`已新增 ${n} 人，已有成员保留原角色`, `${n} added. Existing roles preserved.`),
        );
      setRole('member');
    },
    onError: () =>
      errorToast(t('分配失败，请刷新后重试', 'Could not assign members. Refresh and retry.')),
    onSettled: () => directory.refetch(),
  });
  const review = useMutation({
    mutationFn: (body: { id: string; status: string }) => writeWorkforce('admin/review', body),
    onError: () => errorToast(t('审批失败，请检查最新状态', 'Check the latest request status.')),
    onSettled: () => directory.refetch(),
  });
  const control = 'h-9 rounded-md border bg-background px-2 text-sm';
  return (
    <AdminPageShell
      title={t('平台成员管理', 'Manage people')}
      description={t(
        '仅列出已验证邮箱的可用账号。添加成员无需再次发送邀请。',
        'Add verified users without sending another invitation.',
      )}
    >
      <div className="space-y-6">
        <nav className="flex flex-wrap gap-4 text-sm underline">
          <Link href="/admin/workspaces">{t('全部工作区', 'Workspaces')}</Link>
          <Link href="/admin/sandboxes">{t('沙箱资源', 'Sandboxes')}</Link>
          <Link href="/admin/analytics">{t('用量分析', 'Usage analytics')}</Link>
          <Link href="/workspaces/new">{t('新建工作区', 'Create workspace')}</Link>
        </nav>
        {directory.isPending ? (
          <p>{t('正在加载…', 'Loading…')}</p>
        ) : directory.isError ? (
          <Button onClick={() => void directory.refetch()}>
            {t('加载失败，重试', 'Failed to load. Retry')}
          </Button>
        ) : (
          <>
            <section className="space-y-3">
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant={all ? 'outline' : 'default'}
                  onClick={() => {
                    setAll(false);
                    setChecked([]);
                  }}
                >
                  {t('待分配', 'Unassigned')} ({people.filter((p) => !p.accounts.length).length})
                </Button>
                <Button
                  size="sm"
                  variant={all ? 'default' : 'outline'}
                  onClick={() => {
                    setAll(true);
                    setChecked([]);
                  }}
                >
                  {t('全部用户', 'All users')} ({people.length})
                </Button>
              </div>
              <Input
                aria-label={t('搜索邮箱', 'Search email')}
                placeholder={t('搜索邮箱', 'Search email')}
                value={filter}
                onChange={(e) => {
                  setFilter(e.target.value);
                  setChecked([]);
                }}
              />
              <div className="flex flex-wrap gap-2">
                <select
                  className={control}
                  aria-label={t('工作区', 'Workspace')}
                  value={workspace}
                  onChange={(e) => {
                    setWorkspace(e.target.value);
                    setChecked([]);
                    setRole('member');
                  }}
                >
                  <option value="">{t('选择目标工作区', 'Choose workspace')}</option>
                  {spaces.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
                <select
                  aria-label={t('角色', 'Role')}
                  className={control}
                  value={role}
                  onChange={(e) => setRole(e.target.value)}
                >
                  <option value="member">{t('成员', 'Member')}</option>
                  <option value="manager">{t('经理', 'Manager')}</option>
                  <option value="admin">{t('工作区管理员', 'Workspace admin')}</option>
                </select>
                <Button
                  disabled={!target || !selected.length || assign.isPending}
                  onClick={() => {
                    if (
                      target &&
                      window.confirm(
                        t(
                          `将选中的 ${selected.length} 人以 ${role} 角色加入「${target.name}」？`,
                          `Add ${selected.length} to ${target.name} as ${role}?`,
                        ),
                      )
                    )
                      assign.mutate();
                  }}
                >
                  {t('添加成员', 'Add members')} ({selected.length}/50)
                </Button>
              </div>
              {target && <EmailInviteLink key={target.id} workspaceId={target.id} />}
              {!visible.length && (
                <p className="text-muted-foreground text-sm">
                  {t('没有匹配的用户', 'No matching users')}
                </p>
              )}
              <div className="max-h-80 divide-y overflow-auto">
                {visible.map((p) => {
                  const existing = !!target && p.accounts.includes(target.account_id);
                  return (
                    <label key={p.id} className="flex items-center gap-3 py-3 text-sm">
                      <input
                        type="checkbox"
                        checked={checked.includes(p.id) && !existing}
                        disabled={
                          !target ||
                          existing ||
                          assign.isPending ||
                          (!checked.includes(p.id) && checked.length >= 50)
                        }
                        onChange={(e) =>
                          setChecked(
                            e.target.checked
                              ? [...checked, p.id]
                              : checked.filter((id) => id !== p.id),
                          )
                        }
                      />
                      <span className="break-all">{p.email}</span>
                      <span className="text-muted-foreground ml-auto">
                        {spaces
                          .filter((s) => p.accounts.includes(s.account_id))
                          .map((s) => s.name)
                          .join(', ')}
                      </span>
                    </label>
                  );
                })}
              </div>
            </section>
            <section className="space-y-3">
              <h2 className="font-medium">{t('新建工作区申请', 'Workspace creation requests')}</h2>
              <p className="text-muted-foreground text-sm">
                {t(
                  '批准仅记录决定。创建后，请在上方把申请人加入工作区。',
                  'Approval records the decision only. After creating the workspace, add the requester above.',
                )}
              </p>
              {!requests.length && <p className="text-sm">{t('暂无申请', 'No requests')}</p>}
              {requests.map((r) => (
                <div key={r.id} className="flex flex-wrap items-center gap-2 border-t py-2 text-sm">
                  <span className="mr-auto break-all">
                    {r.name} · {r.email}
                  </span>
                  {r.status === 'pending' ? (
                    <>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={review.isPending}
                        onClick={() => review.mutate({ id: r.id, status: 'rejected' })}
                      >
                        {t('拒绝', 'Decline')}
                      </Button>
                      <Button
                        size="sm"
                        disabled={review.isPending}
                        onClick={() => review.mutate({ id: r.id, status: 'approved' })}
                      >
                        {t('批准', 'Approve')}
                      </Button>
                    </>
                  ) : r.status === 'approved' ? (
                    t('已批准', 'Approved')
                  ) : (
                    t('已拒绝', 'Declined')
                  )}
                </div>
              ))}
            </section>
          </>
        )}
      </div>
    </AdminPageShell>
  );
}
