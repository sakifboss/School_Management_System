import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { getRouteApi, Link, useNavigate } from '@tanstack/react-router'
import { ArrowLeft, FileDown, Loader2, Paperclip, Pencil, Pin, Trash2, Upload, X } from 'lucide-react'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { Can } from '@/components/common/can'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { DateText } from '@/components/common/date-text'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { formatBytes } from '@/lib/format/bytes'

import {
  downloadAttachment,
  noticeQuery,
  useDeleteAttachment,
  useDeleteNotice,
  useUploadAttachment,
  type Notice,
  type NoticeAttachment,
} from '../api'
import { useAudienceText } from '../audience'
import { useNoticesError } from '../errors'
import { NoticeStateBadge } from './notice-bits'
import { NoticeFormDialog } from './notice-form-dialog'

const route = getRouteApi('/_app/notices/$noticeId')
const MAX_FILES = 5
const MAX_BYTES = 5 * 1024 * 1024

/** One notice: its text, who it's for, attachments; managers edit, delete and attach files. */
export function NoticePage() {
  const { t } = useTranslation()
  const { noticeId } = route.useParams()
  const { data: n } = useSuspenseQuery(noticeQuery(noticeId))
  const audience = useAudienceText()

  return (
    <div className="space-y-6">
      <Link
        to="/notices"
        className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" aria-hidden />
        {t('notices.backToList')}
      </Link>
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
            {n.is_pinned && <Pin className="size-5 text-amber-600" aria-label={t('notices.pinned')} />}
            {n.title}
          </h1>
          <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <DateText value={n.publish_at} variant="datetime" />
            {n.expires_at && (
              <span>
                · {t('notices.until')} <DateText value={n.expires_at} variant="datetime" />
              </span>
            )}
            <NoticeStateBadge state={n.state} />
          </p>
          <p className="text-sm text-muted-foreground">{audience(n)}</p>
        </div>
        <Can permission="notices:write">
          <ManagerActions notice={n} />
        </Can>
      </header>

      <Card>
        <CardContent>
          {n.body ? (
            <p className="text-sm leading-relaxed whitespace-pre-wrap">{n.body}</p>
          ) : (
            <p className="text-sm text-muted-foreground">{t('notices.noBody')}</p>
          )}
        </CardContent>
      </Card>

      <Attachments notice={n} />
    </div>
  )
}

function ManagerActions({ notice }: { notice: Notice }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const remove = useDeleteNotice()
  const errs = useNoticesError()
  const [editing, setEditing] = useState(false)
  const [deleting, setDeleting] = useState(false)
  return (
    <div className="flex gap-2">
      <Button variant="outline" onClick={() => setEditing(true)}>
        <Pencil className="size-4" aria-hidden />
        {t('common.edit')}
      </Button>
      <Button variant="outline" className="text-destructive" onClick={() => setDeleting(true)}>
        <Trash2 className="size-4" aria-hidden />
        {t('common.delete')}
      </Button>
      <NoticeFormDialog open={editing} onOpenChange={setEditing} notice={notice} />
      <ConfirmDialog
        open={deleting}
        onOpenChange={setDeleting}
        title={t('notices.deleteTitle', { title: notice.title })}
        description={t('notices.deleteHint')}
        confirmLabel={t('common.delete')}
        destructive
        onConfirm={async () => {
          try {
            await remove.mutateAsync(notice.id)
            toast.success(t('common.deleted'))
            await navigate({ to: '/notices' })
          } catch (err) {
            toast.error(errs.message(err))
            throw err
          }
        }}
      />
    </div>
  )
}

function Attachments({ notice }: { notice: Notice }) {
  const { t, i18n } = useTranslation()
  const upload = useUploadAttachment(notice.id)
  const remove = useDeleteAttachment(notice.id)
  const errs = useNoticesError()
  const input = useRef<HTMLInputElement>(null)
  const download = useMutation({
    mutationFn: (a: NoticeAttachment) => downloadAttachment(notice.id, a),
    onError: (err) => toast.error(errs.message(err)),
  })

  async function onPick(file: File | undefined) {
    if (!file) return
    // Quick checks before sending; the API checks the real type from the bytes.
    if (file.size > MAX_BYTES) return void toast.error(t('notices.attachments.tooBig'))
    try {
      await upload.mutateAsync(file)
      toast.success(t('notices.attachments.added', { name: file.name }))
    } catch (err) {
      toast.error(errs.message(err))
    } finally {
      if (input.current) input.current.value = ''
    }
  }

  const full = notice.attachments.length >= MAX_FILES
  return (
    <section className="space-y-2" aria-labelledby="notice-files">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="notice-files" className="flex items-center gap-1.5 font-medium">
          <Paperclip className="size-4" aria-hidden />
          {t('notices.attachments.title')}
        </h2>
        <Can permission="notices:write">
          <input
            ref={input}
            type="file"
            accept="application/pdf,image/jpeg,image/png"
            className="sr-only"
            aria-label={t('notices.attachments.choose')}
            onChange={(e) => void onPick(e.target.files?.[0])}
          />
          <Button
            variant="outline"
            size="sm"
            disabled={upload.isPending || full}
            onClick={() => input.current?.click()}
          >
            {upload.isPending ? (
              <Loader2 className="size-4 animate-spin" aria-hidden />
            ) : (
              <Upload className="size-4" aria-hidden />
            )}
            {full ? t('notices.attachments.full') : t('notices.attachments.add')}
          </Button>
        </Can>
      </div>
      {notice.attachments.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('notices.attachments.none')}</p>
      ) : (
        <ul className="divide-y rounded-lg border">
          {notice.attachments.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-sm">
              <span>
                {a.file_name}{' '}
                <span className="text-xs text-muted-foreground">({formatBytes(a.size_bytes, i18n.language)})</span>
              </span>
              <span className="flex gap-1">
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={t('notices.attachments.downloadOf', { name: a.file_name })}
                  disabled={download.isPending}
                  onClick={() => download.mutate(a)}
                >
                  <FileDown className="size-4" aria-hidden />
                  {t('common.download')}
                </Button>
                <Can permission="notices:write">
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-destructive"
                    aria-label={t('notices.attachments.removeOf', { name: a.file_name })}
                    disabled={remove.isPending}
                    onClick={() =>
                      remove.mutate(a.id, {
                        onSuccess: () => toast.success(t('common.deleted')),
                        onError: (err) => toast.error(errs.message(err)),
                      })
                    }
                  >
                    <X className="size-4" aria-hidden />
                  </Button>
                </Can>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
