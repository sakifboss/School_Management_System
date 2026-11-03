import type { ReactNode } from 'react'

import { useMe } from '@/features/auth/api'
import { hasPermission } from '@/lib/auth/permissions'

type Props = {
  /** One permission, or a list where any one is enough. */
  permission: string | readonly string[]
  children: ReactNode
  /** Shown instead when the user lacks the permission (default: nothing). */
  fallback?: ReactNode
}

/**
 * Shows its children only to users with the permission (CLAUDE.md rule 4):
 *
 *   <Can permission="students:write"><Button>Add student</Button></Can>
 *
 * This hides actions; it does not secure them. The API checks every request.
 */
export function Can({ permission, children, fallback = null }: Props) {
  const { data: me } = useMe()
  return hasPermission(me, permission) ? children : fallback
}
