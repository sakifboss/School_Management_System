import { Download, FileText, Trash2, Upload } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { Can } from '@/components/common/can'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { DateText } from '@/components/common/date-text'
import { EmptyState } from '@/components/common/empty-state'
import { FormDialog } from '@/components/common/form-dialog'
import { SelectField } from '@/components/common/select-field'
import { Button } from '@/components/ui/button'
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { useMe } from '@/features/auth/api'
import { hasPermission } from '@/lib/auth/permissions'
import { formatBytes } from '@/lib/format/bytes'

import {
  downloadDocument,
  useDeleteDocument,
  useUploadDocument,
  type StudentDocument,
  type StudentProfile,
} from '../api'
import { useStudentsError } from '../errors'

const KINDS = ['birth_certificate', 'photo', 'transfer_certificate', 'marksheet', 'other'] as const
const TYPES = ['application/pdf', 'image/jpeg', 'image/png']
const MAX_BYTES = 5 * 1024 * 1024

export function DocumentsTab({ student }: { student: StudentProfile }) {
  const { t, i18n } = useTranslation()
  const { data: me } = useMe()
  const canWrite = hasPermission(me, 'students:write')
  const remove = useDeleteDocument(student.id)
  const errs = useStudentsError()
  const [uploading, setUploading] = useState(false)
  const [deleting, setDeleting] = useState<StudentDocument | null>(null)

  async function download(doc: StudentDocument) {
    try {
      await downloadDocument(student.id, doc)
    } catch (err) {
      toast.error(errs.message(err))
    }
  }

  return (
    <section className="space-y-4">
      <div className="flex justify-end">
        <Can permission="students:write">
          <Button onClick={() => setUploading(true)}>
            <Upload className="size-4" aria-hidden />
            {t('students.profile.upload')}
          </Button>
        </Can>
      </div>
      {student.documents.length === 0 ? (
        <EmptyState icon={FileText} title={t('students.profile.noDocuments')} />
      ) : (
        <ul className="divide-y rounded-lg border">
          {student.documents.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center gap-3 p-3 text-sm">
              <FileText className="size-5 text-muted-foreground" aria-hidden />
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{d.file_name}</p>
                <p className="text-xs text-muted-foreground">
                  {t(`students.docKind.${d.kind}`)} · {formatBytes(d.size_bytes, i18n.language)} ·{' '}
                  <DateText value={d.created_at} />
                </p>
              </div>
              <Button
                size="sm"
                variant="outline"
                onClick={() => void download(d)}
                aria-label={`${t('common.download')}: ${d.file_name}`}
              >
                <Download className="size-4" aria-hidden />
                {t('common.download')}
              </Button>
              {canWrite && (
                <Button
                  size="sm"
                  variant="outline"
                  className="text-destructive"
                  onClick={() => setDeleting(d)}
                  aria-label={`${t('common.delete')}: ${d.file_name}`}
                >
                  <Trash2 className="size-4" aria-hidden />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}

      <UploadDialog open={uploading} onOpenChange={setUploading} studentId={student.id} />
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={t('students.profile.deleteDocTitle', { name: deleting?.file_name ?? '' })}
        confirmLabel={t('common.delete')}
        destructive
        onConfirm={async () => {
          try {
            await remove.mutateAsync(deleting!.id)
            toast.success(t('common.deleted'))
          } catch (err) {
            toast.error(errs.message(err))
            throw err
          }
        }}
      />
    </section>
  )
}

function UploadDialog({
  open,
  onOpenChange,
  studentId,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  studentId: string
}) {
  const { t } = useTranslation()
  const upload = useUploadDocument(studentId)
  const errs = useStudentsError()
  const [kind, setKind] = useState<StudentDocument['kind']>('birth_certificate')
  const [file, setFile] = useState<File | null>(null)
  const [error, setError] = useState<string | null>(null)

  // Start fresh next time: reset when the dialog closes (not in an effect).
  function change(next: boolean) {
    if (!next) {
      setFile(null)
      setError(null)
      setKind('birth_certificate')
    }
    onOpenChange(next)
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    // Quick checks here; the API detects the real type from the bytes.
    if (!file) return setError(t('validation.required'))
    if (!TYPES.includes(file.type) || file.size > MAX_BYTES || file.size === 0)
      return setError(t('students.profile.fileHint'))
    setError(null)
    try {
      await upload.mutateAsync({ file, kind })
      toast.success(t('common.saved'))
      change(false)
    } catch (err) {
      setError(errs.message(err))
    }
  }

  return (
    <FormDialog
      open={open}
      onOpenChange={change}
      title={t('students.profile.uploadTitle')}
      onSubmit={(e) => void submit(e)}
      pending={upload.isPending}
    >
      <SelectField
        label={t('students.profile.kind')}
        value={kind}
        onChange={(e) => setKind(e.target.value as StudentDocument['kind'])}
        options={KINDS.map((k) => ({ value: k, label: t(`students.docKind.${k}`) }))}
      />
      <Field data-invalid={!!error || undefined}>
        <FieldLabel htmlFor="doc-file">{t('students.profile.file')}</FieldLabel>
        <Input
          id="doc-file"
          type="file"
          accept={TYPES.join(',')}
          aria-invalid={!!error || undefined}
          aria-describedby="doc-file-hint"
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
        />
        <FieldDescription id="doc-file-hint" className="text-xs">
          {t('students.profile.fileHint')}
        </FieldDescription>
        {error && <FieldError>{error}</FieldError>}
      </Field>
    </FormDialog>
  )
}
