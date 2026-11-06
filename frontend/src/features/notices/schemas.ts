import { z } from 'zod'

import { fromDhakaInput, toDhakaInput } from '@/lib/format/dates'

import type { Notice, NoticeInput } from './api'

// Messages are i18n keys, translated by the fields. Limits match openapi.yaml.

/** Who a notice can be for; none ticked = everyone. */
export const AUDIENCE_ROLES = ['school_admin', 'teacher', 'accountant', 'librarian', 'student', 'guardian'] as const

/** datetime-local value ("2026-03-20T09:00", Dhaka time) or "". */
const when = z.union([z.literal(''), z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, 'validation.date')])

export const noticeSchema = z
  .object({
    title: z.string().trim().min(1, 'validation.required').max(200),
    body: z.string().max(10000),
    audience_roles: z.array(z.enum(AUDIENCE_ROLES)),
    class_id: z.string(),
    section_id: z.string(),
    publish_at: when,
    expires_at: when,
    is_pinned: z.boolean(),
  })
  // Same-format strings compare like times. No publish time = now (on create).
  .refine((v) => !v.expires_at || v.expires_at > (v.publish_at || toDhakaInput(new Date().toISOString())), {
    path: ['expires_at'],
    message: 'notices.validation.expiresAfter',
  })
export type NoticeValues = z.infer<typeof noticeSchema>

export const emptyNotice: NoticeValues = {
  title: '',
  body: '',
  audience_roles: [],
  class_id: '',
  section_id: '',
  publish_at: '',
  expires_at: '',
  is_pinned: false,
}

export function fromNotice(n: Notice): NoticeValues {
  return {
    title: n.title,
    body: n.body,
    audience_roles: n.audience_roles.filter((r): r is (typeof AUDIENCE_ROLES)[number] =>
      (AUDIENCE_ROLES as readonly string[]).includes(r),
    ),
    class_id: n.class_id ?? '',
    section_id: n.section_id ?? '',
    publish_at: toDhakaInput(n.publish_at),
    expires_at: toDhakaInput(n.expires_at),
    is_pinned: n.is_pinned,
  }
}

/** The request body; an empty publish time is left out (create: now, edit: unchanged). */
export function toNoticeInput(v: NoticeValues): NoticeInput {
  const publish = fromDhakaInput(v.publish_at)
  return {
    title: v.title,
    body: v.body,
    audience_roles: v.audience_roles,
    // A section alone is enough: the API fills in its class.
    class_id: v.section_id ? null : v.class_id || null,
    section_id: v.section_id || null,
    ...(publish ? { publish_at: publish } : {}),
    expires_at: fromDhakaInput(v.expires_at),
    is_pinned: v.is_pinned,
  }
}
