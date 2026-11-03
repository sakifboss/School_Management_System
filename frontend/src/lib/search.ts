import { z } from 'zod'

export const PAGE_SIZES = [10, 20, 50, 100] as const
export const DEFAULT_PAGE_SIZE = 20

/**
 * URL search params shared by every list page (CLAUDE.md rule 5): the page,
 * page size and search box live in the URL, so reload / back / a shared
 * link shows the same list. Use it in a route:
 *
 *   validateSearch: listSearchSchema.extend({ class_id: z.string().uuid().optional() })
 *
 * Bad values in the URL fall back to defaults instead of crashing the page.
 */
export const listSearchSchema = z.object({
  page: z.coerce.number().int().min(1).catch(1).default(1),
  page_size: z.coerce
    .number()
    .refine((n) => (PAGE_SIZES as readonly number[]).includes(n))
    .catch(DEFAULT_PAGE_SIZE)
    .default(DEFAULT_PAGE_SIZE),
  q: z.string().trim().max(100).optional().catch(undefined),
})

export type ListSearch = z.infer<typeof listSearchSchema>
