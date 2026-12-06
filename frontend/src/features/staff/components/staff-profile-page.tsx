import { useSuspenseQuery } from '@tanstack/react-query'
import { getRouteApi, Link, useNavigate } from '@tanstack/react-router'
import { ArrowLeft, BookOpen, KeyRound, Pencil, Trash2, UsersRound } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { Can } from '@/components/common/can'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { DateText } from '@/components/common/date-text'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'

import { staffQuery, useDeleteStaff, useDeleteStaffPhoto, useSetStaffPhoto, type StaffProfile } from '../api'
import { useStaffError } from '../errors'
import { canHaveLogin } from '../schemas'
import { AccountDialog } from './account-dialog'
import { PhotoControls } from './photo-controls'
import { StaffAvatar } from './staff-avatar'
import { StaffFormDialog } from './staff-form-dialog'

const route = getRouteApi('/_app/staff/$staffId')

export function StaffProfilePage() {
  const { t } = useTranslation()
  const { staffId } = route.useParams()
  // The loader already fetched it, so this never suspends on first render.
  const { data: s } = useSuspenseQuery(staffQuery(staffId))

  return (
    <div className="space-y-6">
      <Link to="/staff" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden />
        {t('staff.profile.backToList')}
      </Link>

      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-wrap items-start gap-4">
          <div className="flex flex-col items-center gap-2">
            <StaffAvatar
              staffId={s.id}
              name={s.full_name}
              hasPhoto={s.has_photo}
              className="size-20"
              fallbackClassName="text-xl"
            />
            <Can permission="staff:write">
              <AdminPhotoControls staff={s} />
            </Can>
          </div>
          <div className="space-y-1">
            <h1 className="text-2xl font-semibold tracking-tight">{s.full_name}</h1>
            {s.full_name_bn && (
              <p className="text-muted-foreground" lang="bn">
                {s.full_name_bn}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              <span className="font-mono">{s.employee_code}</span>
              <span>{[t(`staff.types.${s.staff_type}`), s.designation].filter(Boolean).join(' · ')}</span>
              <Badge variant={s.status === 'active' ? 'secondary' : 'outline'}>{t(`staff.statuses.${s.status}`)}</Badge>
              {s.has_login && (
                <Badge variant="outline">
                  <KeyRound aria-hidden />
                  {t('staff.profile.hasLogin')}
                </Badge>
              )}
            </div>
          </div>
        </div>
        <ProfileActions staff={s} />
      </header>

      <Overview staff={s} />
      <div className="grid gap-6 lg:grid-cols-2">
        <Teaching staff={s} />
        <ClassTeacherOf staff={s} />
      </div>
    </div>
  )
}

function AdminPhotoControls({ staff }: { staff: StaffProfile }) {
  const upload = useSetStaffPhoto(staff.id)
  const remove = useDeleteStaffPhoto(staff.id)
  return (
    <PhotoControls
      hasPhoto={staff.has_photo}
      name={staff.full_name}
      upload={upload.mutateAsync}
      remove={remove.mutateAsync}
      pending={upload.isPending || remove.isPending}
      compact
    />
  )
}

function ProfileActions({ staff }: { staff: StaffProfile }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const remove = useDeleteStaff()
  const errs = useStaffError()
  const [editing, setEditing] = useState(false)
  const [account, setAccount] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const busy = staff.assignments.length > 0 || staff.class_teacher_of.length > 0
  return (
    <Can permission="staff:write">
      <div className="flex flex-wrap gap-2">
        {canHaveLogin(staff) && (
          <Button variant="outline" onClick={() => setAccount(true)}>
            <KeyRound className="size-4" aria-hidden />
            {t('staff.account.open')}
          </Button>
        )}
        <Button variant="outline" onClick={() => setEditing(true)}>
          <Pencil className="size-4" aria-hidden />
          {t('staff.profile.edit')}
        </Button>
        <Button variant="outline" className="text-destructive" onClick={() => setDeleting(true)}>
          <Trash2 className="size-4" aria-hidden />
          {t('staff.profile.delete')}
        </Button>
      </div>
      <StaffFormDialog open={editing} onOpenChange={setEditing} staff={staff} />
      <AccountDialog open={account} onOpenChange={setAccount} staff={staff} />
      <ConfirmDialog
        open={deleting}
        onOpenChange={setDeleting}
        title={t('staff.profile.deleteTitle', { name: staff.full_name })}
        // Say up front why it will fail; the API checks it again.
        description={busy ? t('staff.errors.staff_has_assignments') : t('staff.profile.deleteHint')}
        confirmLabel={t('common.delete')}
        destructive
        onConfirm={async () => {
          try {
            await remove.mutateAsync(staff.id)
            toast.success(t('common.deleted'))
            await navigate({ to: '/staff' })
          } catch (err) {
            toast.error(errs.message(err))
            throw err
          }
        }}
      />
    </Can>
  )
}

function Overview({ staff: s }: { staff: StaffProfile }) {
  const { t } = useTranslation()
  const f = (k: string) => t(`staff.fields.${k}` as never)
  const none = <span className="text-muted-foreground">{t('common.none')}</span>
  const rows: [string, ReactNode][] = [
    [f('gender'), t(`students.gender.${s.gender as 'male'}`)],
    [f('phone'), s.phone || none],
    [f('email'), s.email || none],
    [f('joiningDate'), s.joining_date ? <DateText value={s.joining_date} /> : none],
    [f('dob'), s.date_of_birth ? <DateText value={s.date_of_birth} /> : none],
    [f('nid'), s.nid ? <span className="font-mono">{s.nid}</span> : none],
    [f('qualification'), s.qualification || none],
    [f('address'), s.address || none],
  ]
  return (
    <Card>
      <CardContent>
        <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-4">
          {rows.map(([label, value]) => (
            <div key={label} className="space-y-0.5">
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd className="text-sm">{value}</dd>
            </div>
          ))}
        </dl>
      </CardContent>
    </Card>
  )
}

/**
 * Subjects taught this (active) year, sorted by class then section. `manage`
 * links each class to its assignments page (admins); My Profile shows text.
 */
export function Teaching({ staff, manage = true }: { staff: StaffProfile; manage?: boolean }) {
  const { t } = useTranslation()
  const rows = [...staff.assignments].sort(
    (a, b) =>
      a.class_name.localeCompare(b.class_name, undefined, { numeric: true }) ||
      a.section_name.localeCompare(b.section_name) ||
      a.subject_code.localeCompare(b.subject_code),
  )
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <BookOpen className="size-4" aria-hidden />
          {t('staff.profile.teaching')}
        </CardTitle>
      </CardHeader>
      <CardContent>
        {rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('staff.profile.noTeaching')}</p>
        ) : (
          <Table aria-label={t('staff.profile.teaching')}>
            <TableHeader>
              <TableRow>
                <TableHead>{t('staff.assignments.classSection')}</TableHead>
                <TableHead>{t('staff.assignments.subject')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((a) => (
                <TableRow key={a.id}>
                  <TableCell>
                    {manage ? (
                      <Link
                        to="/staff/assignments"
                        search={{ class_id: a.class_id }}
                        className="underline-offset-4 hover:underline"
                      >
                        {a.class_name} · {a.section_name}
                      </Link>
                    ) : (
                      `${a.class_name} · ${a.section_name}`
                    )}
                  </TableCell>
                  <TableCell>
                    <span className="mr-2 font-mono text-xs text-muted-foreground">{a.subject_code}</span>
                    {a.subject_name}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  )
}

export function ClassTeacherOf({ staff }: { staff: StaffProfile }) {
  const { t } = useTranslation()
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <UsersRound className="size-4" aria-hidden />
          {t('staff.profile.classTeacherOf')}
        </CardTitle>
      </CardHeader>
      <CardContent>
        {staff.class_teacher_of.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('staff.profile.noClassTeacher')}</p>
        ) : (
          <ul className="flex flex-wrap gap-2">
            {staff.class_teacher_of.map((c) => (
              <li key={c.id}>
                <Badge variant="secondary">
                  {c.class_name} · {c.section_name}
                </Badge>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}
