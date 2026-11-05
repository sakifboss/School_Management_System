import { Pencil } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { DateText } from '@/components/common/date-text'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { localizeDigits } from '@/lib/format/numerals'

import type { ExamSubject } from '../api'
import { full, pass, PARTS } from '../marks-grid'

type Props = {
  subjects: ExamSubject[]
  /** Shows an edit button per subject (the wizard's step 2). */
  onEdit?: (subject: ExamSubject) => void
}

/** The exam's subjects with date and marks scheme ("70 / 23" = full / pass). */
export function ExamSubjectsTable({ subjects, onEdit }: Props) {
  const { t, i18n } = useTranslation()
  const n = (v: number) => localizeDigits(v, i18n.language)
  return (
    <div className="overflow-x-auto rounded-lg border">
      <Table aria-label={t('exams.subjects.table')}>
        <TableHeader>
          <TableRow className="bg-muted/50">
            <TableHead>{t('exams.subjects.subject')}</TableHead>
            <TableHead>{t('exams.fields.examDate')}</TableHead>
            {PARTS.map((p) => (
              <TableHead key={p} className="text-right">
                {t(`academics.subjects.${p}`)}
              </TableHead>
            ))}
            <TableHead className="text-right">{t('academics.subjects.total')}</TableHead>
            {onEdit && (
              <TableHead>
                <span className="sr-only">{t('common.actions')}</span>
              </TableHead>
            )}
          </TableRow>
        </TableHeader>
        <TableBody>
          {subjects.map((s) => (
            <TableRow key={s.id}>
              <TableCell>
                <span className="flex flex-wrap items-center gap-1.5">
                  <span className="font-mono text-xs text-muted-foreground">{s.code}</span>
                  <span className="font-medium">{s.name}</span>
                  {s.is_optional && <Badge variant="outline">{t('exams.subjects.optional')}</Badge>}
                </span>
              </TableCell>
              <TableCell>
                {s.exam_date ? <DateText value={s.exam_date} /> : <span className="text-muted-foreground">—</span>}
              </TableCell>
              {PARTS.map((p) => (
                <TableCell key={p} className="text-right tabular-nums">
                  {full(s, p) > 0 ? (
                    <span
                      aria-label={t('exams.subjects.scheme', { full: n(full(s, p)), pass: n(pass(s, p)) })}
                      title={t('exams.subjects.scheme', { full: n(full(s, p)), pass: n(pass(s, p)) })}
                    >
                      {n(full(s, p))} <span className="text-muted-foreground">/ {n(pass(s, p))}</span>
                    </span>
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </TableCell>
              ))}
              <TableCell className="text-right font-medium tabular-nums">{n(s.total_full_marks)}</TableCell>
              {onEdit && (
                <TableCell className="text-right">
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={t('exams.subjects.editOf', { subject: s.name })}
                    onClick={() => onEdit(s)}
                  >
                    <Pencil className="size-4" aria-hidden />
                    {t('common.edit')}
                  </Button>
                </TableCell>
              )}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}
