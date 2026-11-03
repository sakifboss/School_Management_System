import { zodResolver } from '@hookform/resolvers/zod'
import { useQuery } from '@tanstack/react-query'
import { useBlocker, useNavigate } from '@tanstack/react-router'
import { Check, Loader2, Plus } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { FormProvider, useFieldArray, useForm, useFormContext, useWatch, type Path } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { FormAlert } from '@/components/common/form-alert'
import { SelectField } from '@/components/common/select-field'
import { TextField } from '@/components/common/text-field'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { classesQuery, yearsQuery } from '@/features/academics/api'
import { intInput } from '@/features/academics/schemas'
import { useMe } from '@/features/auth/api'
import { fieldErrors, isApiError } from '@/lib/api/errors'
import { hasPermission } from '@/lib/auth/permissions'
import { localizeDigits } from '@/lib/format/numerals'
import { cn } from '@/lib/utils'

import {
  admissionSchema,
  emptyAdmission,
  formPathFor,
  newGuardianEntry,
  STEP_FIELDS,
  stepOf,
  STEPS,
  toAdmissionRequest,
  type AdmissionValues,
  type Step,
} from '../admission-schema'
import { studentsQuery, useAdmitStudent } from '../api'
import { useStudentsError } from '../errors'
import { GuardianEntry } from './guardian-entry'
import { StudentFields } from './student-fields'

/**
 * Multi-step admission: student -> guardians -> class & roll -> review. One
 * form holds every step; "Continue" validates only the current step, and the
 * whole thing is sent as ONE request (student + guardians + enrollment are
 * saved in one transaction by the API).
 */
export function AdmissionForm() {
  const { t, i18n } = useTranslation()
  const n = (v: number) => localizeDigits(v, i18n.language)
  const navigate = useNavigate()
  const admit = useAdmitStudent()
  const errs = useStudentsError()
  const { data: me } = useMe()
  const canSearchGuardians = hasPermission(me, 'sections:all')

  const form = useForm<AdmissionValues>({ resolver: zodResolver(admissionSchema), defaultValues: emptyAdmission })
  const { errors } = form.formState
  // Subscribe to isDirty so react-hook-form keeps formState.isDirty current.
  void form.formState.isDirty
  const guardians = useFieldArray({ control: form.control, name: 'guardians' })
  const [step, setStep] = useState<Step>('student')
  const [phoneTaken, setPhoneTaken] = useState<{ index: number; guardianId: string } | null>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const stepIndex = STEPS.indexOf(step)

  // Leaving with half-filled data asks first (not after a successful admit).
  // One stable callback that asks the form at navigation time: the router
  // registers the blocker in an effect, so a new inline function (or a ref
  // copied in another effect) could be read stale right after typing.
  const done = useRef(false)
  const shouldBlock = useCallback(() => !done.current && form.formState.isDirty, [form])
  const blocker = useBlocker({ shouldBlockFn: shouldBlock, enableBeforeUnload: shouldBlock, withResolver: true })

  // Move focus to the step's heading so screen readers announce the new step.
  useEffect(() => {
    heading.current?.focus()
  }, [step])

  async function next() {
    const ok = await form.trigger(STEP_FIELDS[step] as unknown as Path<AdmissionValues>[], { shouldFocus: true })
    if (ok) setStep(STEPS[stepIndex + 1]!)
  }

  async function submit(values: AdmissionValues) {
    setPhoneTaken(null)
    try {
      const profile = await admit.mutateAsync(toAdmissionRequest(values))
      done.current = true
      toast.success(t('students.admission.admitted', { name: profile.full_name, code: profile.student_code }))
      await navigate({ to: '/students/$studentId', params: { studentId: profile.id } })
    } catch (err) {
      showServerError(err)
    }
  }
  // An event handler (not created during render) so the refs it sets are fine.
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    // Enter in a field before the last step means "Continue", not "admit".
    if (step !== 'review') {
      e.preventDefault()
      void next()
      return
    }
    void form.handleSubmit(submit)(e)
  }

  function showServerError(err: unknown) {
    const goTo = (path: string, message: string) => {
      form.setError(path as Path<AdmissionValues>, { type: 'server', message })
      setStep(stepOf(path))
    }
    if (isApiError(err) && err.code === 'roll_taken') return goTo('enrollment.roll', t('students.errors.roll_taken'))
    if (isApiError(err) && err.code === 'duplicate') return goTo('student_code', t('students.errors.duplicate'))
    if (isApiError(err) && err.code === 'guardian_phone_taken') {
      const key = Object.keys(err.details).find((k) => /^guardians\[\d+\]\.phone$/.test(k))
      const index = Number(/\d+/.exec(key ?? '')?.[0] ?? 0)
      setPhoneTaken({ index, guardianId: String(err.details.existing_guardian_id ?? '') })
      return goTo(`guardians.${index}.guardian.phone`, t('students.admission.phoneTaken'))
    }
    const fields = Object.entries(fieldErrors(err))
    if (fields.length > 0) {
      for (const [k, message] of fields)
        form.setError(formPathFor(k) as Path<AdmissionValues>, { type: 'server', message })
      return setStep(stepOf(formPathFor(fields[0]![0])))
    }
    form.setError('root.server', { type: 'server', message: errs.message(err) })
  }

  function chooseExisting(index: number, guardianId: string) {
    form.setValue(`guardians.${index}.mode`, 'existing', { shouldDirty: true })
    form.setValue(`guardians.${index}.guardian_id`, guardianId, { shouldDirty: true })
    form.clearErrors(`guardians.${index}`)
    setPhoneTaken(null)
  }

  return (
    <FormProvider {...form}>
      <form onSubmit={onSubmit} noValidate className="space-y-6">
        <Stepper current={step} onGo={(s) => STEPS.indexOf(s) < stepIndex && setStep(s)} />
        <h2 ref={heading} tabIndex={-1} className="text-lg font-semibold outline-none">
          {t(`students.admission.steps.${step}`)}{' '}
          <span className="text-sm font-normal text-muted-foreground">
            {t('students.admission.stepOf', { step: n(stepIndex + 1), steps: n(STEPS.length) })}
          </span>
        </h2>
        {errors.root?.server && <FormAlert>{errors.root.server.message}</FormAlert>}

        {step === 'student' && (
          <Card>
            <CardContent className="space-y-4">
              <StudentFields register={(name) => form.register(`student.${name}`)} errors={errors.student} />
              <TextField
                label={t('students.fields.studentCode')}
                hint={t('students.fields.studentCodeHint')}
                registration={form.register('student_code')}
                error={errors.student_code}
              />
            </CardContent>
          </Card>
        )}

        {step === 'guardians' && (
          <div className="space-y-4">
            {guardians.fields.map((field, i) => (
              <GuardianEntry
                key={field.id}
                index={i}
                canRemove={guardians.fields.length > 1}
                onRemove={() => {
                  guardians.remove(i)
                  const primary = form.getValues('primary')
                  if (primary >= i && primary > 0) form.setValue('primary', primary - 1)
                }}
                canSearch={canSearchGuardians}
                phoneTakenBy={phoneTaken?.index === i ? phoneTaken.guardianId : undefined}
                onUseExisting={(gid) => chooseExisting(i, gid)}
              />
            ))}
            {errors.guardians?.root?.message && <FormAlert>{t(errors.guardians.root.message as never)}</FormAlert>}
            <Button type="button" variant="outline" onClick={() => guardians.append(newGuardianEntry('mother'))}>
              <Plus className="size-4" aria-hidden />
              {t('students.admission.addGuardian')}
            </Button>
          </div>
        )}

        {step === 'enrollment' && <EnrollmentStep />}
        {step === 'review' && <ReviewStep />}

        <div className="flex flex-wrap justify-between gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={stepIndex === 0 || admit.isPending}
            onClick={() => setStep(STEPS[stepIndex - 1]!)}
          >
            {t('common.back')}
          </Button>
          {/* Different keys: React must not reuse the "Continue" <button> as the
              submit button, or the click that opens Review would also submit. */}
          {step === 'review' ? (
            <Button key="submit" type="submit" disabled={admit.isPending}>
              {admit.isPending && <Loader2 className="size-4 animate-spin" aria-hidden />}
              {t('students.admission.submit')}
            </Button>
          ) : (
            // A submit button too, so Enter in any field works; onSubmit turns it into "Continue".
            <Button key="next" type="submit">
              {t('common.continue')}
            </Button>
          )}
        </div>
      </form>

      <ConfirmDialog
        open={blocker.status === 'blocked'}
        onOpenChange={(open) => !open && blocker.reset?.()}
        title={t('common.unsavedChanges')}
        confirmLabel={t('common.discard')}
        destructive
        onConfirm={() => blocker.proceed?.()}
      />
    </FormProvider>
  )
}

function Stepper({ current, onGo }: { current: Step; onGo: (s: Step) => void }) {
  const { t, i18n } = useTranslation()
  const at = STEPS.indexOf(current)
  return (
    <ol className="flex flex-wrap gap-2" aria-label={t('students.admission.title')}>
      {STEPS.map((s, i) => (
        <li key={s}>
          <button
            type="button"
            onClick={() => onGo(s)}
            disabled={i >= at}
            aria-current={i === at ? 'step' : undefined}
            className={cn(
              'flex items-center gap-2 rounded-full border px-3 py-1 text-sm',
              i === at && 'border-primary bg-primary text-primary-foreground',
              i < at && 'hover:bg-muted',
              i > at && 'text-muted-foreground',
            )}
          >
            <span className="flex size-5 items-center justify-center rounded-full bg-background/20 text-xs" aria-hidden>
              {i < at ? <Check className="size-3" /> : localizeDigits(i + 1, i18n.language)}
            </span>
            {t(`students.admission.steps.${s}`)}
          </button>
        </li>
      ))}
    </ol>
  )
}

function EnrollmentStep() {
  const { t } = useTranslation()
  const { register, control, formState, setValue, getValues } = useFormFields()
  const years = useQuery(yearsQuery)
  const classes = useQuery(classesQuery)
  const classId = useWatch({ control, name: 'enrollment.class_id' })
  const sectionId = useWatch({ control, name: 'enrollment.section_id' })
  const sections = classes.data?.find((c) => c.id === classId)?.sections ?? []
  const e = formState.errors.enrollment
  // Suggest the next free roll in the chosen section (the API still checks it).
  const roster = useQuery({
    ...studentsQuery({ section_id: sectionId, page: 1, page_size: 100 }),
    enabled: !!sectionId,
  })
  const nextRoll = roster.data ? Math.max(0, ...roster.data.data.map((s) => s.enrollment.roll)) + 1 : undefined
  useEffect(() => {
    if (nextRoll && !getValues('enrollment.roll')) setValue('enrollment.roll', nextRoll)
  }, [nextRoll, getValues, setValue])

  const active = years.data?.find((y) => y.is_active)
  return (
    <Card>
      <CardContent className="space-y-4">
        <p className="text-sm">
          <span className="text-muted-foreground">{t('students.fields.year')}: </span>
          <span className="font-medium">{active?.name ?? '…'}</span>
        </p>
        <div className="grid gap-4 sm:grid-cols-3">
          <SelectField
            label={t('students.fields.class')}
            placeholder={t('students.fields.select')}
            options={(classes.data ?? []).map((c) => ({ value: c.id, label: c.name }))}
            error={e?.class_id}
            {...register('enrollment.class_id', {
              onChange: () => {
                setValue('enrollment.section_id', '')
                setValue('enrollment.roll', undefined as never)
              },
            })}
          />
          <SelectField
            label={t('students.fields.section')}
            placeholder={t('students.fields.select')}
            disabled={!classId}
            options={sections.map((s) => ({ value: s.id, label: s.name }))}
            error={e?.section_id}
            {...register('enrollment.section_id', { onChange: () => setValue('enrollment.roll', undefined as never) })}
          />
          <TextField
            label={t('students.fields.roll')}
            type="number"
            inputMode="numeric"
            min={1}
            max={9999}
            registration={register('enrollment.roll', intInput)}
            error={e?.roll}
          />
        </div>
      </CardContent>
    </Card>
  )
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex gap-2 text-sm">
      <dt className="w-40 shrink-0 text-muted-foreground">{label}</dt>
      <dd>{children}</dd>
    </div>
  )
}

function ReviewStep() {
  const { t } = useTranslation()
  const { getValues } = useFormFields()
  const classes = useQuery(classesQuery)
  const v = getValues()
  const klass = classes.data?.find((c) => c.id === v.enrollment.class_id)
  const section = klass?.sections.find((s) => s.id === v.enrollment.section_id)
  return (
    <div className="grid gap-4 md:grid-cols-3">
      <Card>
        <CardContent className="space-y-2">
          <h3 className="font-medium">{t('students.admission.reviewStudent')}</h3>
          <dl className="space-y-1">
            <Row label={t('students.fields.fullName')}>{v.student.full_name}</Row>
            {v.student.full_name_bn && <Row label={t('students.fields.fullNameBn')}>{v.student.full_name_bn}</Row>}
            <Row label={t('students.fields.gender')}>
              {v.student.gender && t(`students.gender.${v.student.gender}`)}
            </Row>
          </dl>
        </CardContent>
      </Card>
      <Card>
        <CardContent className="space-y-2">
          <h3 className="font-medium">{t('students.admission.reviewGuardians')}</h3>
          <ul className="space-y-1 text-sm">
            {v.guardians.map((g, i) => (
              <li key={i}>
                {g.mode === 'existing'
                  ? t('students.admission.existingGuardian')
                  : `${g.guardian.full_name} (${g.guardian.phone})`}
                {' · '}
                {t(`students.relation.${g.relation}`)}
                {i === v.primary && (
                  <span className="ml-1 text-muted-foreground">({t('students.admission.primaryMark')})</span>
                )}
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
      <Card>
        <CardContent className="space-y-2">
          <h3 className="font-medium">{t('students.admission.reviewEnrollment')}</h3>
          <p className="text-sm">
            {klass?.name} · {section?.name} · {t('students.list.rollShort', { roll: v.enrollment.roll })}
          </p>
        </CardContent>
      </Card>
    </div>
  )
}

// The steps read the admission form from context (FormProvider above).
function useFormFields() {
  return useFormContext<AdmissionValues>()
}
