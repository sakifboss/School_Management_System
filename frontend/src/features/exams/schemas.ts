import { z } from 'zod'

import { checkScheme, schemeShape } from '@/features/academics/schemas'

import type { Exam, ExamSubject, ExamSubjectInput } from './api'

// Messages are i18n keys, translated by the fields. Limits match openapi.yaml.

/** A date input: "" means no date. */
const optionalDate = z.union([z.literal(''), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'validation.date')])

/** Step 1 of the wizard: which class, the name and the dates. */
export const examSchema = z
  .object({
    class_id: z.string().min(1, 'validation.required'),
    name: z.string().trim().min(1, 'validation.required').max(100),
    start_date: optionalDate,
    end_date: optionalDate,
  })
  .refine((v) => !v.start_date || !v.end_date || v.end_date >= v.start_date, {
    path: ['end_date'],
    message: 'validation.endNotBeforeStart',
  })
export type ExamValues = z.infer<typeof examSchema>

export const emptyExam = (classId = ''): ExamValues => ({ class_id: classId, name: '', start_date: '', end_date: '' })

export function fromExam(e: Exam): ExamValues {
  return { class_id: e.class_id, name: e.name, start_date: e.start_date ?? '', end_date: e.end_date ?? '' }
}

export function toExamDates(v: ExamValues) {
  return { name: v.name, start_date: v.start_date || null, end_date: v.end_date || null }
}

/** One exam subject: its date and marks scheme. */
export const examSubjectSchema = z.object({ exam_date: optionalDate, ...schemeShape }).superRefine(checkScheme)
export type ExamSubjectValues = z.infer<typeof examSubjectSchema>

export function fromExamSubject(s: ExamSubject): ExamSubjectValues {
  return {
    exam_date: s.exam_date ?? '',
    cq_full_marks: s.cq_full_marks,
    cq_pass_marks: s.cq_pass_marks,
    mcq_full_marks: s.mcq_full_marks,
    mcq_pass_marks: s.mcq_pass_marks,
    practical_full_marks: s.practical_full_marks,
    practical_pass_marks: s.practical_pass_marks,
  }
}

export function toExamSubjectInput(v: ExamSubjectValues): ExamSubjectInput {
  return { ...v, exam_date: v.exam_date || null }
}

/** Unlocking a published exam needs a reason (audited), 5 to 500 characters. */
export const unlockSchema = z.object({
  reason: z.string().trim().min(5, 'exams.unlock.reasonShort').max(500, 'exams.unlock.reasonLong'),
})
export type UnlockValues = z.infer<typeof unlockSchema>

/** The setup wizard's steps (?step= on /exams/$examId/setup). */
export const SETUP_STEPS = ['details', 'subjects', 'review'] as const
export type SetupStep = (typeof SETUP_STEPS)[number]
