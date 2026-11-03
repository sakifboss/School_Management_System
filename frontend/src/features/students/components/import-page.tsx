import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { CircleCheck, Download, FileUp, Loader2 } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { FormAlert } from '@/components/common/form-alert'
import { PageHeader } from '@/components/common/page-header'
import { SelectField } from '@/components/common/select-field'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { yearsQuery } from '@/features/academics/api'
import { isApiError } from '@/lib/api/errors'
import { localizeDigits } from '@/lib/format/numerals'

import { downloadImportTemplate, useImportStudents, type ImportResult } from '../api'
import { useStudentsError } from '../errors'

type RowError = ImportResult['errors'][number]
const MAX_ROWS = 2000

/**
 * CSV import in two steps: "Check file" (dry run: the API validates every
 * row and saves nothing) shows the row errors; only a fully valid file can be
 * imported. The import itself is all-or-nothing on the server.
 */
export function ImportPage() {
  const { t, i18n } = useTranslation()
  const n = (v: number) => localizeDigits(v, i18n.language)
  const navigate = useNavigate()
  const years = useQuery(yearsQuery)
  const run = useImportStudents()
  const errs = useStudentsError()
  const [file, setFile] = useState<File | null>(null)
  const [yearId, setYearId] = useState('')
  const [result, setResult] = useState<{ total: number; errors: RowError[] } | null>(null)
  const [error, setError] = useState<string | null>(null)

  function reset() {
    setResult(null)
    setError(null)
  }

  async function go(dryRun: boolean) {
    if (!file) return setError(t('students.import.chooseFile'))
    reset()
    try {
      const r = await run.mutateAsync({ file, academicYearId: yearId || undefined, dryRun })
      if (!dryRun) {
        toast.success(t('students.import.imported', { created: n(r.created) }))
        await navigate({ to: '/students' })
        return
      }
      setResult({ total: r.total_rows, errors: r.errors })
    } catch (err) {
      if (isApiError(err) && err.code === 'import_failed') {
        // The real import found errors (e.g. data changed since the check).
        const d = err.details as { total_rows?: number; rows?: RowError[] }
        setResult({ total: d.total_rows ?? 0, errors: d.rows ?? [] })
        setError(t('students.errors.import_failed'))
      } else if (isApiError(err) && err.status === 413) {
        setError(t('students.import.tooLarge'))
      } else if (isApiError(err) && err.status === 422 && 'file' in err.details) {
        setError(t('students.import.tooManyRows', { max: n(MAX_ROWS) }))
      } else {
        setError(errs.message(err))
      }
    }
  }

  async function template() {
    try {
      await downloadImportTemplate()
    } catch (err) {
      toast.error(errs.message(err))
    }
  }

  const checked = result !== null && !error
  const allValid = checked && result.errors.length === 0 && result.total > 0

  return (
    <>
      <PageHeader
        title={t('students.import.title')}
        description={t('students.import.hint')}
        actions={
          <Button variant="outline" onClick={() => void template()}>
            <Download className="size-4" aria-hidden />
            {t('students.import.template')}
          </Button>
        }
      />
      <Card>
        <CardContent className="space-y-4">
          <p className="text-sm text-muted-foreground">{t('students.import.templateHint')}</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <SelectField
              label={t('students.fields.year')}
              value={yearId}
              placeholder={years.data?.find((y) => y.is_active)?.name ?? '…'}
              options={(years.data ?? []).filter((y) => !y.is_active).map((y) => ({ value: y.id, label: y.name }))}
              onChange={(e) => {
                setYearId(e.target.value)
                reset()
              }}
            />
            <Field>
              <FieldLabel htmlFor="import-file">{t('students.import.file')}</FieldLabel>
              <Input
                id="import-file"
                type="file"
                accept=".csv,text/csv"
                aria-describedby="import-file-hint"
                onChange={(e) => {
                  setFile(e.target.files?.[0] ?? null)
                  reset() // a new file must be checked again
                }}
              />
              <FieldDescription id="import-file-hint" className="text-xs">
                {t('students.import.tooManyRows', { max: n(MAX_ROWS) })}
              </FieldDescription>
            </Field>
          </div>
          {error && <FormAlert>{error}</FormAlert>}
          <div className="flex flex-wrap gap-2">
            <Button variant={allValid ? 'outline' : 'default'} disabled={run.isPending} onClick={() => void go(true)}>
              {run.isPending && run.variables?.dryRun && <Loader2 className="size-4 animate-spin" aria-hidden />}
              {result ? t('students.import.recheck') : t('students.import.check')}
            </Button>
            {allValid && (
              <Button disabled={run.isPending} onClick={() => void go(false)}>
                {run.isPending && !run.variables?.dryRun ? (
                  <Loader2 className="size-4 animate-spin" aria-hidden />
                ) : (
                  <FileUp className="size-4" aria-hidden />
                )}
                {t('students.import.import', { rows: n(result.total) })}
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {result && (
        <section aria-live="polite" className="space-y-3">
          {/* Rows with problems come from the error list: the API's valid_rows is
              0 whenever any row fails (all-or-nothing), which would read wrongly. */}
          <p className="text-sm font-medium">
            {result.errors.length === 0
              ? t('students.import.summaryOk', { total: n(result.total) })
              : t('students.import.summary', {
                  total: n(result.total),
                  bad: n(new Set(result.errors.map((e) => e.row)).size),
                })}
          </p>
          {result.errors.length === 0 ? (
            result.total > 0 && (
              <FormAlert variant="success">
                <span className="flex items-center gap-2">
                  <CircleCheck className="size-4" aria-hidden />
                  {t('students.import.allValid')}
                </span>
              </FormAlert>
            )
          ) : (
            <>
              <h2 className="font-medium text-destructive">{t('students.import.errorsTitle')}</h2>
              <div className="overflow-x-auto rounded-lg border">
                <Table aria-label={t('students.import.errorsTitle')}>
                  <TableHeader>
                    <TableRow>
                      <TableHead scope="col">{t('students.import.row')}</TableHead>
                      <TableHead scope="col">{t('students.import.field')}</TableHead>
                      <TableHead scope="col">{t('students.import.message')}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {result.errors.map((e, i) => (
                      <TableRow key={`${e.row}-${e.field}-${i}`}>
                        <TableCell className="tabular-nums">{n(e.row)}</TableCell>
                        <TableCell className="font-mono text-xs">{e.field}</TableCell>
                        <TableCell>{e.message}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </>
          )}
        </section>
      )}

      <div>
        <Button variant="link" asChild className="h-auto p-0">
          <Link to="/students">{t('students.profile.backToList')}</Link>
        </Button>
      </div>
    </>
  )
}
