import { useMutation } from '@tanstack/react-query'
import { FileDown, Loader2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'

import { downloadMarksheetPdf } from '../api'
import { useExamsError } from '../errors'

type Props = {
  examId: string
  enrollmentId: string
  /** Accessible name for icon-only buttons in tables, e.g. "Marksheet PDF, Rafiq Islam". */
  label?: string
  compact?: boolean
}

/** Downloads a marksheet PDF rendered by the API (the filename comes from the API). */
export function PdfButton({ examId, enrollmentId, label, compact }: Props) {
  const { t } = useTranslation()
  const errs = useExamsError()
  const download = useMutation({
    mutationFn: () => downloadMarksheetPdf(examId, enrollmentId),
    onError: (err) => toast.error(errs.message(err)),
  })
  const icon = download.isPending ? (
    <Loader2 className="size-4 animate-spin" aria-hidden />
  ) : (
    <FileDown className="size-4" aria-hidden />
  )
  return compact ? (
    <Button
      variant="ghost"
      size="sm"
      aria-label={label ?? t('exams.results.pdf')}
      disabled={download.isPending}
      onClick={() => download.mutate()}
    >
      {icon}
      {t('exams.results.pdfShort')}
    </Button>
  ) : (
    <Button variant="outline" disabled={download.isPending} onClick={() => download.mutate()}>
      {icon}
      {t('exams.results.pdf')}
    </Button>
  )
}
