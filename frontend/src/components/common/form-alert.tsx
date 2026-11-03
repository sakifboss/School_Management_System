import { CircleAlert, CircleCheck } from 'lucide-react'
import type { ReactNode } from 'react'

import { cn } from '@/lib/utils'

type Props = { children: ReactNode; variant?: 'error' | 'success'; className?: string }

/** A form-level message (e.g. "Email or password is incorrect"), announced to screen readers. */
export function FormAlert({ children, variant = 'error', className }: Props) {
  const Icon = variant === 'error' ? CircleAlert : CircleCheck
  return (
    <div
      role={variant === 'error' ? 'alert' : 'status'}
      className={cn(
        'flex items-start gap-2 rounded-lg border p-3 text-sm',
        variant === 'error'
          ? 'border-destructive/30 bg-destructive/5 text-destructive'
          : 'border-emerald-600/30 bg-emerald-600/5 text-emerald-700 dark:text-emerald-400',
        className,
      )}
    >
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
      <div>{children}</div>
    </div>
  )
}
