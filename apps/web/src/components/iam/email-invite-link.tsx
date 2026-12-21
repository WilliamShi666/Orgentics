'use client';

import { useCopy, writeWorkforce } from '@/features/workspace/workforce';
import { Button } from '@kortix/ui/button';
import { Input } from '@kortix/ui/input';
import { errorToast, successToast } from '@kortix/ui/toast';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';

type Result =
  { url: string; expires_at: string } | { conflict: 'pending' | 'member' | 'ambiguous' };
type InviteProps = { workspaceId: string; onCreated?: () => void };

export function EmailInviteLink(props: InviteProps) {
  return (
    <div className="space-y-5">
      <InviteForm {...props} general />
      <InviteForm {...props} general={false} />
    </div>
  );
}

function InviteForm({
  general,
  workspaceId,
  onCreated,
}: {
  general: boolean;
  workspaceId: string;
  onCreated?: () => void;
}) {
  const t = useCopy();
  const [email, setEmail] = useState('');
  const create = useMutation({
    mutationFn: () =>
      writeWorkforce<Result>(
        'invite-link',
        general
          ? { workspace: workspaceId, kind: 'general' }
          : { workspace: workspaceId, email: email.trim() },
      ),
    onSuccess: (data) => {
      if ('url' in data) onCreated?.();
    },
    retry: false,
  });
  const data = create.data;
  const message = create.isError
    ? t('无法创建，请检查邮箱和管理权限。', 'Check the email and your permissions.')
    : data && 'conflict' in data
      ? {
          pending: t(
            '已有邀请，请从待处理邀请中复制链接或撤销后重新创建。',
            'An invitation already exists. Copy or cancel it in pending invitations.',
          ),
          member: t('该用户已经是工作区成员。', 'Already a member.'),
          ambiguous: t('有多个账号使用这个邮箱，请先核对。', 'Multiple accounts use that address.'),
        }[data.conflict]
      : null;
  return (
    <section className="space-y-2 border-b pb-5">
      <h3 className="text-sm font-medium">
        {general
          ? t('通用一次性邀请', 'One-time guest invitation')
          : t('指定邮箱的一次性邀请', 'One-time email invitation')}
      </h3>
      <p className="text-muted-foreground text-sm">
        {general
          ? t(
              '无需预填邮箱。首位通过邮箱验证并登录的新成员将自动加入此工作区。链接 3 小时内有效，仅可领取一次，请私下分享。',
              'No email needed in advance. The first verified non-member to sign in joins this workspace as a member. Share privately. Valid once for 3 hours.',
            )
          : t(
              '仅指定邮箱验证登录后可直接加入，角色为成员。链接 3 小时内有效，领取后失效。请自行分享，不会自动发邮件。',
              'Only the verified recipient can join as a member. The link expires after one use or three hours. Share it yourself. No email is sent.',
            )}
      </p>
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!create.isPending && (general || email.trim())) create.mutate();
        }}
      >
        {!general && (
          <Input
            className="min-w-48 flex-1"
            type="email"
            aria-label={t('受邀邮箱', 'Recipient email')}
            placeholder={t('输入受邀人的邮箱', 'Recipient email')}
            required
            maxLength={255}
            value={email}
            disabled={create.isPending}
            onChange={(e) => {
              setEmail(e.target.value);
              create.reset();
            }}
          />
        )}
        <Button
          type="submit"
          disabled={create.isPending || (!general && !email.trim()) || !!(data && 'url' in data)}
        >
          {general
            ? t('创建通用邀请链接', 'Create guest link')
            : t('创建指定邮箱邀请', 'Create email invite')}
        </Button>
      </form>
      {message && (
        <p role="alert" className="text-destructive text-sm">
          {message}
        </p>
      )}
      {data && 'url' in data && (
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <Input
              readOnly
              aria-label={
                general
                  ? t('通用邀请链接', 'Guest link')
                  : t('指定邮箱邀请链接', 'Email invite link')
              }
              value={data.url}
              onFocus={(e) => e.currentTarget.select()}
            />
            <Button
              type="button"
              variant="outline"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(data.url);
                  successToast(t('已复制一次性邀请链接', 'Invitation copied'));
                } catch {
                  errorToast(t('请手动复制上方链接', 'Copy the link manually'));
                }
              }}
            >
              {t('复制邀请链接', 'Copy invitation')}
            </Button>
          </div>
          {general && (
            <Button type="button" variant="outline" onClick={() => create.reset()}>
              {t(
                '准备下一份邀请（原链接仍有效）',
                'Prepare another invitation (previous link stays valid)',
              )}
            </Button>
          )}
          <p className="text-muted-foreground text-sm">
            {t('到期时间', 'Expires')} · {new Date(data.expires_at).toLocaleString()}
          </p>
        </div>
      )}
    </section>
  );
}
