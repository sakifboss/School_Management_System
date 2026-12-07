import type { ActivityItem } from './api'

/** The actions the UI has words for (openapi.yaml listActivity), as i18n keys. */
export const KNOWN_ACTIONS = [
  'student_admit',
  'student_delete',
  'staff_create',
  'staff_delete',
  'user_create',
  'password_change',
  'password_reset',
  'fee_structure_create',
  'fee_structure_update',
  'fee_structure_delete',
  'attendance_edit_past',
  'marks_save',
  'exam_publish',
  'exam_unlock',
  'invoices_generate',
  'invoice_discount',
  'invoice_cancel',
  'payment_create',
  'notice_create',
  'notice_delete',
  'event_create',
  'event_update',
  'event_delete',
  'emergency_contact_create',
  'emergency_contact_update',
  'emergency_contact_delete',
  'emergency_contact_reorder',
] as const
export type ActionKey = (typeof KNOWN_ACTIONS)[number]

/**
 * The i18n key for an item's verb. Most actions are "<thing>.<verb>"
 * ("payment.create" → "payment_create"); a few older ones are a bare verb
 * with the entity beside it ("create" on "fee_structure" →
 * "fee_structure_create"). Null for an action this build has no words for.
 */
export function actionKey(item: Pick<ActivityItem, 'action' | 'entity'>): ActionKey | null {
  const key = item.action.includes('.') ? item.action.replace('.', '_') : `${item.entity}_${item.action}`
  return (KNOWN_ACTIONS as readonly string[]).includes(key) ? (key as ActionKey) : null
}

/** What the change was about: a title, a name or a number from the details. */
export function subjectOf(item: Pick<ActivityItem, 'details'>): string | null {
  for (const k of ['title', 'full_name', 'name', 'receipt_no', 'invoice_no', 'email', 'period', 'date'] as const) {
    const v = item.details[k]
    if (typeof v === 'string' && v !== '') return v
  }
  return null
}

/** The money of a change (payments, discounts), integer poisha. */
export function amountOf(item: Pick<ActivityItem, 'details'>): number | null {
  const v = item.details.amount_poisha ?? item.details.discount_poisha
  return typeof v === 'number' ? v : null
}
