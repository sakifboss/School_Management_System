import { zodResolver } from '@hookform/resolvers/zod'
import { useQuery } from '@tanstack/react-query'
import { Mail, Save, UserX } from 'lucide-react'
import { useEffect, useId, type ReactNode } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { DateText } from '@/components/common/date-text'
import { EmptyState } from '@/components/common/empty-state'
import { ErrorState } from '@/components/common/error-state'
import { FormAlert } from '@/components/common/form-alert'
import { PageHeader } from '@/components/common/page-header'
import { TextField } from '@/components/common/text-field'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Field, FieldError, FieldLabel } from '@/components/ui/field'
import { Skeleton } from '@/components/ui/skeleton'
import { applyApiErrors } from '@/lib/api/form-errors'

import { useDeleteMyPhoto, useUpdateMyContact, useUploadMyPhoto, type StaffProfile } from '../api'
import { useStaffError } from '../errors'
import { myStaffQuery } from '../my-sections'
import { contactSchema, fromStaffContact, type ContactValues } from '../schemas'
import { PhotoControls } from './photo-controls'
import { StaffAvatar } from './staff-avatar'
import { ClassTeacherOf, Teaching } from './staff-profile-page'

/** /profile: the signed-in staff member's own record, photo and duties (Teacher panel "My Profile"). */
export function MyProfilePage() {
  const { t } = useTranslation()
  const q = useQuery(myStaffQuery)
  return (
    <>
      <PageHeader title={t('profile.title')} description={t('profile.description')} />
      {q.error ? (
        <ErrorState onRetry={() => void q.refetch()} />
      ) : q.isPending ? (
        <div className="space-y-6" aria-busy="true">
          <Skeleton className="h-36 w-full rounded-lg" />
          <Skeleton className="h-64 w-full rounded-lg" />
        </div>
      ) : q.data === null ? (
        // A login without a staff record (e.g. a school admin account).
        <EmptyState icon={UserX} title={t('profile.notStaffTitle')} description={t('profile.notStaffHint')} />
      ) : (
        <Profile s={q.data} />
      )}
    </>
  )
}

function Profile({ s }: { s: StaffProfile }) {
  const { t } = useTranslation()
  const upload = useUploadMyPhoto()
  const remove = useDeleteMyPhoto()
  return (
    <div className="space-y-6">
      <Card>
        <CardContent className="flex flex-wrap items-center gap-6">
          <StaffAvatar
            staffId={s.id}
            name={s.full_name}
            hasPhoto={s.has_photo}
            className="size-24"
            fallbackClassName="text-2xl"
          />
          <div className="min-w-0 flex-1 space-y-1">
            <h2 className="text-xl font-semibold">{s.full_name}</h2>
            {s.full_name_bn && (
              <p className="text-muted-foreground" lang="bn">
                {s.full_name_bn}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              <span className="font-mono">{s.employee_code}</span>
              <span>{[t(`staff.types.${s.staff_type}`), s.designation].filter(Boolean).join(' · ')}</span>
              <Badge variant={s.status === 'active' ? 'secondary' : 'outline'}>{t(`staff.statuses.${s.status}`)}</Badge>
            </div>
            {s.email && (
              <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
                <Mail className="size-4" aria-hidden />
                {s.email}
              </p>
            )}
            <div className="pt-2">
              <PhotoControls
                hasPhoto={s.has_photo}
                name={s.full_name}
                upload={upload.mutateAsync}
                remove={remove.mutateAsync}
                pending={upload.isPending || remove.isPending}
              />
              <p className="mt-1 text-xs text-muted-foreground">{t('profile.photo.hint')}</p>
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <ContactForm s={s} />
        <Details s={s} />
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <Teaching staff={s} manage={false} />
        <ClassTeacherOf staff={s} />
      </div>
    </div>
  )
}

const FIELDS = ['phone', 'address', 'qualification'] as const

/** Phone, address and qualification: the fields the API lets staff change themselves. */
function ContactForm({ s }: { s: StaffProfile }) {
  const { t, i18n } = useTranslation()
  const addressId = useId()
  const save = useUpdateMyContact()
  const errs = useStaffError()
  const form = useForm<ContactValues>({ resolver: zodResolver(contactSchema), defaultValues: fromStaffContact(s) })
  const { errors, isDirty } = form.formState

  // A form library reset, not React state: show the saved values once the profile reloads.
  useEffect(() => {
    form.reset(fromStaffContact(s))
  }, [s, form])

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      await save.mutateAsync(values)
      toast.success(t('profile.saved'))
    } catch (err) {
      applyApiErrors(err, form.setError, FIELDS, { codes: errs.codes, fallback: errs.message(err) })
    }
  })

  const addressError = errors.address?.message
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t('profile.contact')}</CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} noValidate className="space-y-4">
          {errors.root?.server?.message && <FormAlert>{errors.root.server.message}</FormAlert>}
          <TextField
            label={t('staff.fields.phone')}
            type="tel"
            autoComplete="tel"
            maxLength={20}
            registration={form.register('phone')}
            error={errors.phone}
          />
          <Field data-invalid={!!addressError || undefined}>
            <FieldLabel htmlFor={addressId}>{t('staff.fields.address')}</FieldLabel>
            <textarea
              id={addressId}
              rows={3}
              maxLength={500}
              aria-invalid={!!addressError || undefined}
              className="min-h-20 w-full rounded-lg border border-input bg-transparent px-2.5 py-2 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm dark:bg-input/30"
              {...form.register('address')}
            />
            {addressError && (
              <FieldError>{i18n.exists(addressError) ? String(t(addressError as never)) : addressError}</FieldError>
            )}
          </Field>
          <TextField
            label={t('staff.fields.qualification')}
            maxLength={300}
            registration={form.register('qualification')}
            error={errors.qualification}
          />
          <p className="text-xs text-muted-foreground">{t('profile.contactHint')}</p>
          <Button type="submit" disabled={save.isPending || !isDirty}>
            <Save className="size-4" aria-hidden />
            {save.isPending ? t('common.saving') : t('common.save')}
          </Button>
        </form>
      </CardContent>
    </Card>
  )
}

/** What only the office can change (name, dates, NID): read-only here. */
function Details({ s }: { s: StaffProfile }) {
  const { t } = useTranslation()
  const f = (k: string) => t(`staff.fields.${k}` as never)
  const none = <span className="text-muted-foreground">{t('common.none')}</span>
  const rows: [string, ReactNode][] = [
    [f('gender'), t(`students.gender.${s.gender as 'male'}`)],
    [f('email'), s.email || none],
    [f('joiningDate'), s.joining_date ? <DateText value={s.joining_date} /> : none],
    [f('dob'), s.date_of_birth ? <DateText value={s.date_of_birth} /> : none],
    [f('nid'), s.nid ? <span className="font-mono">{s.nid}</span> : none],
  ]
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t('profile.details')}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
          {rows.map(([label, value]) => (
            <div key={label} className="space-y-0.5">
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd className="text-sm">{value}</dd>
            </div>
          ))}
        </dl>
        <p className="text-xs text-muted-foreground">{t('profile.detailsHint')}</p>
      </CardContent>
    </Card>
  )
}
