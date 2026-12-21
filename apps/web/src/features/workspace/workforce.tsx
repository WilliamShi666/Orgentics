'use client';
import { MFA_AAL_QUERY_KEY } from '@/hooks/account/use-mfa';
import { useLocale } from '@/i18n/use-translations';
import { supabaseMFAService } from '@/lib/supabase/mfa';
import { backendApi } from '@kortix/sdk';
import { Button } from '@kortix/ui/button';
import { Input } from '@kortix/ui/input';
import { errorToast, infoToast, successToast } from '@kortix/ui/toast';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';

export async function readWorkforce<T>(path: string) {
  const r = await backendApi.get<T>('/workforce/' + path, { showErrors: false });
  if (r.error || !r.data) throw r.error ?? new Error('Missing result');
  return r.data;
}
export async function writeWorkforce<T>(path: string, body: Record<string, unknown>) {
  const r = await backendApi.post<T>('/workforce/' + path, body, { showErrors: false });
  if (r.error || !r.data) throw r.error ?? new Error('Missing result');
  return r.data;
}
export function useCopy() {
  const locale = useLocale();
  return (zh: string, en: string) => (locale === 'zh' ? zh : en);
}
export function RegistrationAlerts({ userId }: { userId: string }) {
  const t = useCopy();
  const aal = useQuery({
    queryKey: MFA_AAL_QUERY_KEY,
    queryFn: () => supabaseMFAService.getAAL(),
    staleTime: 10000,
  });
  const summary = useQuery({
    queryKey: ['workforce-summary', userId],
    enabled: aal.data?.current_level === 'aal2',
    queryFn: () =>
      readWorkforce<{ total: number; latest: string | null; requests: number }>('admin/summary'),
    retry: false,
    refetchInterval: 30000,
  });
  const { data } = summary;
  useEffect(() => {
    if (!data) return;
    const key = 'workforce-notice-' + userId;
    const mark = JSON.stringify(data);
    if (sessionStorage.getItem(key) === mark) return;
    sessionStorage.setItem(key, mark);
    if (!data.total && !data.requests) return;
    infoToast(
      t(
        `${data.total} 位用户待分配，${data.requests} 项新建申请`,
        `${data.total} unassigned users, ${data.requests} creation requests`,
      ),
      {
        id: key,
        actions: [
          {
            label: t('前往处理', 'Review'),
            onClick: () => window.location.assign('/admin/workforce'),
          },
        ],
      },
    );
  }, [data, userId, t]);
  return null;
}

type RequestRow = { name: string; status: string };
export function RequestCreation({ userId }: { userId: string }) {
  const t = useCopy();
  const [name, setName] = useState('');
  const query = useQuery({
    queryKey: ['workspace-creation', userId],
    queryFn: () => readWorkforce<{ requests: RequestRow[] }>('mine'),
    refetchInterval: 30000,
  });
  const last = query.data?.requests[0];
  const send = useMutation({
    mutationFn: () => writeWorkforce('mine', { name: name.trim() }),
    onSuccess: () => {
      setName('');
      successToast(t('已提交申请', 'Request submitted'));
    },
    onError: () =>
      errorToast(
        t('未能提交，请检查邮箱验证和待处理申请', 'Check email verification and pending requests'),
      ),
    onSettled: () => query.refetch(),
  });
  return (
    <section className="space-y-2">
      <h2 className="text-sm font-medium">{t('申请新建工作区', 'Request a new workspace')}</h2>
      {last && (
        <p className="text-muted-foreground text-sm">
          {last.name} ·{' '}
          {last.status === 'pending'
            ? t('等待管理员审批', 'Pending review')
            : last.status === 'approved'
              ? t(
                  '已批准，等待管理员创建并分配',
                  'Approved. An admin will create and assign the workspace.',
                )
              : t('未批准', 'Declined')}
        </p>
      )}
      {query.isError ? (
        <Button variant="outline" onClick={() => void query.refetch()}>
          {t('重新加载', 'Reload')}
        </Button>
      ) : (
        last?.status !== 'pending' && (
          <form
            className="flex items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (name.trim() && !send.isPending) send.mutate();
            }}
          >
            <Input
              aria-label={t('工作区名称', 'Workspace name')}
              placeholder={t('工作区名称', 'Workspace name')}
              value={name}
              maxLength={80}
              required
              onChange={(e) => setName(e.target.value)}
            />
            <Button type="submit" disabled={!name.trim() || query.isPending || send.isPending}>
              {t('提交申请', 'Submit')}
            </Button>
          </form>
        )
      )}
    </section>
  );
}
