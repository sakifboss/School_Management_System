import { useNavigate } from '@tanstack/react-router'
import { Loader2 } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { isApiError } from '@/lib/api/errors'
import { localizeDigits } from '@/lib/format/numerals'

import { usePublishExam, type Exam } from '../api'
import { useExamsError } from '../errors'

type Missing = { total: number; bySubject: [code: string, count: number][] }

/** 409 marks_missing details: {missing_total, missing_by_subject: {"109": 2}}. */
function missingOf(err: unknown): Missing | null {
  if (!isApiError(err) || err.code !== 'marks_missing') return null
  const by = (err.details.missing_by_subject ?? {}) as Record<string, number>
  return {
    total: Number(err.details.missing_total ?? 0),
    bySubject: Object.entries(by).sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true })),
  }
}

type Props = { exam: Exam; open: boolean; onOpenChange: (open: boolean) => void }

/**
 * "Publish results": the API computes every GPA, ranks the sections and
 * locks the marks. If marks are missing it says how many per subject; the
 * user can then go back and enter them, or publish counting them as absent.
 */
export function PublishDialog({ exam, open, onOpenChange }: Props) {
  const { t, i18n } = useTranslation()
  const n = (v: number) => localizeDigits(v, i18n.language)
  const navigate = useNavigate()
  const publish = usePublishExam(exam.id)
  const errs = useExamsError()
  const [missing, setMissing] = useState<Missing | null>(null)
  const names = new Map(exam.subjects.map((s) => [s.code, s.name]))

  const close = (next: boolean) => {
    if (publish.isPending) return
    if (!next) setMissing(null)
    onOpenChange(next)
  }

  async function run(allowMissing: boolean) {
    try {
      const r = await publish.mutateAsync(allowMissing)
      toast.success(t('exams.publish.done', { students: n(r.students), passed: n(r.passed), failed: n(r.failed) }))
      close(false)
      await navigate({ to: '/exams/$examId/results', params: { examId: exam.id } })
    } catch (err) {
      const m = missingOf(err)
      if (m) setMissing(m)
      else toast.error(errs.message(err))
    }
  }

  return (
    <AlertDialog open={open} onOpenChange={close}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {missing
              ? t('exams.publish.missingTitle', { total: n(missing.total) })
              : t('exams.publish.title', { name: exam.name })}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {missing ? t('exams.publish.missingHint') : t('exams.publish.hint')}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {missing && (
          <ul className="space-y-1 rounded-lg border p-3 text-sm" aria-label={t('exams.publish.missingList')}>
            {missing.bySubject.map(([code, count]) => (
              <li key={code} className="flex justify-between gap-4">
                <span>
                  <span className="font-mono text-xs text-muted-foreground">{code}</span> {names.get(code) ?? ''}
                </span>
                <span className="tabular-nums">{n(count)}</span>
              </li>
            ))}
          </ul>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={publish.isPending}>
            {missing ? t('exams.publish.goBack') : t('common.cancel')}
          </AlertDialogCancel>
          <Button
            variant={missing ? 'destructive' : 'default'}
            disabled={publish.isPending}
            onClick={() => void run(!!missing)}
          >
            {publish.isPending && <Loader2 className="size-4 animate-spin" aria-hidden />}
            {missing ? t('exams.publish.anyway') : t('exams.publish.confirm')}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
