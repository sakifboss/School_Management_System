import { z } from 'zod'

import { AUDIENCE_ROLES } from '@/features/notices/schemas'

import type { EventInput, SchoolEvent } from './api'
import { CATEGORIES } from './calendar'

// Messages are i18n keys, translated by the fields. Limits match openapi.yaml.

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'validation.date')
const time = z.union([z.literal(''), z.string().regex(/^\d{2}:\d{2}$/, 'events.validation.time')])

export const eventSchema = z
  .object({
    title: z.string().trim().min(1, 'validation.required').max(200),
    description: z.string().max(5000),
    category: z.enum(CATEGORIES),
    start_date: date,
    end_date: z.union([z.literal(''), date]),
    all_day: z.boolean(),
    start_time: time,
    end_time: time,
    location: z.string().max(200),
    audience_roles: z.array(z.enum(AUDIENCE_ROLES)),
  })
  // Same-format strings compare like dates / times.
  .refine((v) => !v.end_date || v.end_date >= v.start_date, {
    path: ['end_date'],
    message: 'events.validation.endDate',
  })
  .refine((v) => v.all_day || v.start_time !== '', { path: ['start_time'], message: 'validation.required' })
  .refine((v) => v.all_day || v.end_time !== '', { path: ['end_time'], message: 'validation.required' })
  .refine(
    (v) =>
      v.all_day ||
      !v.start_time ||
      !v.end_time ||
      (v.end_date !== '' && v.end_date > v.start_date) ||
      v.end_time > v.start_time,
    { path: ['end_time'], message: 'events.validation.endTime' },
  )
export type EventValues = z.infer<typeof eventSchema>

export function emptyEvent(day: string): EventValues {
  return {
    title: '',
    description: '',
    category: 'other',
    start_date: day,
    end_date: '',
    all_day: true,
    start_time: '',
    end_time: '',
    location: '',
    audience_roles: [],
  }
}

export function fromEvent(e: SchoolEvent): EventValues {
  return {
    title: e.title,
    description: e.description,
    category: e.category,
    start_date: e.start_date,
    end_date: e.end_date === e.start_date ? '' : e.end_date,
    all_day: e.all_day,
    start_time: e.start_time ?? '',
    end_time: e.end_time ?? '',
    location: e.location,
    audience_roles: e.audience_roles.filter((r): r is (typeof AUDIENCE_ROLES)[number] =>
      (AUDIENCE_ROLES as readonly string[]).includes(r),
    ),
  }
}

/** The request body: an all-day event sends no times; no end date = a one-day event. */
export function toEventInput(v: EventValues): EventInput {
  return {
    title: v.title,
    description: v.description,
    category: v.category,
    start_date: v.start_date,
    end_date: v.end_date || null,
    start_time: v.all_day ? '' : v.start_time,
    end_time: v.all_day ? '' : v.end_time,
    location: v.location,
    audience_roles: v.audience_roles,
  }
}
